import { gameDataPermission } from '@tcg-cards/auth';
import { ORPCError, os as create } from '@orpc/server';
import { z } from 'zod';
import type { D1Database } from '@cloudflare/workers-types';
import { SEARCH_PUBLICATION_GAMES, searchMetaTable, searchPublicationGame } from '@tcg-cards/model/search/publication';
import type { SearchPublicationGame } from '@tcg-cards/model/search/publication';

export { searchPublicationGame, type SearchPublicationGame };

/** Authenticated account supplied by the service after checking its session. */
type SearchD1Account = { id: string, role?: string | null };

/** One verified release attributed to the authenticated account. */
export type SearchD1PublicationAudit = {
  game:        SearchPublicationGame;
  taskRunId:   string;
  userId:      string;
  dataVersion: string;
  releaseHash: string;
};

/** D1 binding name derived from one search publication game. */
export type SearchD1BindingName = `${Uppercase<SearchPublicationGame>}_SEARCH_DB`;

/** Bound D1 search databases available to the internal console service. */
export type SearchD1Env = {
  [G in SearchPublicationGame as SearchD1BindingName]: D1Database;
};

/** Derives the D1 binding name required for one search publication game. */
export function searchD1BindingName(game: SearchPublicationGame): SearchD1BindingName {
  return `${game.toUpperCase()}_SEARCH_DB` as SearchD1BindingName;
}

/** Selects every search D1 binding from a superset Worker environment. */
export function pickSearchD1Bindings(env: SearchD1Env): SearchD1Env {
  const bindings = {} as Record<string, D1Database>;
  for (const game of SEARCH_PUBLICATION_GAMES) {
    const key = searchD1BindingName(game);
    bindings[key] = env[key];
  }
  return bindings as SearchD1Env;
}

const os = create.$context<{
  account:     SearchD1Account | null;
  recordAudit: (audit: SearchD1PublicationAudit) => Promise<void>;
  env:         SearchD1Env;
}>();

const searchD1ExecuteInput = z.object({
  game:       searchPublicationGame,
  statements: z.array(z.string().min(1)).min(1).max(2000),
});

const searchD1StatementResult = z.object({
  success:     z.boolean(),
  durationMs:  z.number().optional(),
  rowsRead:    z.number().optional(),
  rowsWritten: z.number().optional(),
  rows:        z.array(z.record(z.string(), z.unknown())),
});

const searchD1ExecuteOutput = z.object({
  results: z.array(searchD1StatementResult),
});

const searchD1MetaInput = z.object({ game: searchPublicationGame });

const searchD1MetaOutput = z.object({
  values: z.record(z.string(), z.string()),
});

/** Selects the D1 binding bound to one game's search database. */
function searchDatabase(env: SearchD1Env, game: SearchPublicationGame): D1Database {
  return env[searchD1BindingName(game)];
}

/** Rejects calls before they reach either search database binding. */
function requireSearchD1Permission(account: SearchD1Account | null, game: SearchPublicationGame) {
  if (!account) {
    throw new ORPCError('UNAUTHORIZED', { message: '请先登录控制台服务。' });
  }
  if (!gameDataPermission(account.role, game)) {
    throw new ORPCError('FORBIDDEN', { message: '当前账号没有发布该游戏数据的权限。' });
  }
  return account;
}

/** Reads the release identity from the bound search database. */
async function readSearchD1Meta(database: D1Database, game: SearchPublicationGame) {
  try {
    const rows = await database.prepare(`SELECT key, value FROM ${searchMetaTable(game)}`).all<{ key: string, value: string }>();
    return Object.fromEntries(rows.results.map(row => [row.key, row.value]));
  } catch (error) {
    throw new ORPCError('INTERNAL_SERVER_ERROR', {
      message: error instanceof Error ? error.message : 'The search database metadata could not be read.',
    });
  }
}

const searchD1Execute = os
  .input(searchD1ExecuteInput)
  .output(searchD1ExecuteOutput)
  .handler(async ({ context, input }) => {
    requireSearchD1Permission(context.account, input.game);
    const database = searchDatabase(context.env, input.game);
    let results;
    try {
      results = await database.batch(input.statements.map(text => database.prepare(text)));
    } catch (error) {
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: error instanceof Error ? error.message : 'The search database rejected the statement batch.',
      });
    }
    return {
      results: results.map(result => ({
        success:     result.success,
        durationMs:  result.meta?.duration,
        rowsRead:    result.meta?.rows_read,
        rowsWritten: result.meta?.rows_written,
        rows:        (result.results ?? []).map(row => Object.fromEntries(Object.entries(row as Record<string, unknown>).map(
          ([key, value]) => [key, value instanceof Date ? value.toISOString() : value],
        ))),
      })),
    };
  });

const searchD1Meta = os
  .input(searchD1MetaInput)
  .output(searchD1MetaOutput)
  .handler(async ({ context, input }) => {
    requireSearchD1Permission(context.account, input.game);
    const database = searchDatabase(context.env, input.game);
    return { values: await readSearchD1Meta(database, input.game) };
  });

const searchD1RecordPublication = os
  .input(z.object({
    game:          searchPublicationGame,
    taskRunId:     z.uuid(),
    dataVersion:   z.string().min(1),
    releaseHash:   z.string().regex(/^[a-f0-9]{64}$/),
    schemaVersion: z.string().regex(/^\d+$/),
  }))
  .output(z.object({ recorded: z.literal(true) }))
  .handler(async ({ context, input }) => {
    const account = requireSearchD1Permission(context.account, input.game);
    const database = searchDatabase(context.env, input.game);
    const values = await readSearchD1Meta(database, input.game);
    if (values.ready !== '1'
      || values.data_version !== input.dataVersion
      || values.release_hash !== input.releaseHash
      || values.schema_version !== input.schemaVersion) {
      throw new ORPCError('CONFLICT', { message: '远程搜索库版本已变化，无法记录本次发布。' });
    }
    await context.recordAudit({
      game:        input.game,
      taskRunId:   input.taskRunId,
      userId:      account.id,
      dataVersion: input.dataVersion,
      releaseHash: input.releaseHash,
    });
    return { recorded: true as const };
  });

/** Search publication procedures served only by the internal console backend. */
export const searchD1Router = {
  searchD1: { execute: searchD1Execute, meta: searchD1Meta, recordPublication: searchD1RecordPublication },
};

export type SearchD1Router = typeof searchD1Router;
