import { isAbsolute, join } from 'node:path';

import { createDb } from '@tcg-cards/db';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type {
  PokemonSearchPublishReport,
  PokemonSearchPublishUnitOutcome,
} from '@tcg-cards/model/pokemon/search-publish';
import type { ProgressSegment } from '@tcg-cards/model/task';

import { TaskBoundarySignal } from '../../../task/registry';
import type { TaskDefinition, TaskProgressUpdate, TaskStageContext } from '../../../task/registry';
import {
  readLocalDatabaseUrl,
  readSearchServiceSessionOverride,
  type SearchServiceSessionOverride,
} from '../../runtime-config';
import { getPokemonPublishTarget } from '../pokemon/publish-target';
import { createPokemonPostgresActivationUnit } from '../pokemon/search-publish';
import { createSearchD1PublicationTask } from './d1-task';
import { createSearchSqliteExportStage } from './export-stage';
import {
  runSearchActivationUnits,
  type SearchActivationUnit,
  type SearchActivationUnitKey,
} from './lifecycle';
import { createSearchPublicationTask } from './task';

/** Remote claim verified before launching a Pokémon search publication. */
export interface PokemonSearchPublishTarget {
  connectionString: string;
}

/** Progress reported by one storage activation unit. */
export interface PokemonSearchPublishUnitProgress {
  done:  number;
  total: number;
}

/** Collaborators handed to each activation unit while one publication runs. */
export interface PokemonSearchPublishUnitInput {
  directory:        string;
  target:           string;
  connectionString: string;
  taskRunId:        string;
  updateD1:         boolean;
  signal:           AbortSignal;
  reportProgress(key: SearchActivationUnitKey, update: PokemonSearchPublishUnitProgress): Promise<void>;
  checkpoint(
    key:     SearchActivationUnitKey,
    token:   Record<string, unknown>,
    update?: PokemonSearchPublishUnitProgress,
  ): Promise<void>;
}

/** Injectable collaborators for the Pokémon search publication task. */
export interface PokemonSearchPublishTaskDeps {
  readSession?:   () => SearchServiceSessionOverride | null;
  readLocalDb?:   () => string | null;
  resolveTarget?: (targetName: string) => PokemonSearchPublishTarget | null;
  loadExportDdl?: () => Promise<string>;
  exportSearch?: (
    connection: string,
    output: string,
    locales: readonly string[],
    ddl: string,
    onFileWritten?: () => Promise<void>,
  ) => Promise<void>;
  loadFtsSql?:  () => Promise<string>;
  createUnits?: (input: PokemonSearchPublishUnitInput) => SearchActivationUnit[];
}

const D1_SAFE_ERROR_PREFIXES = [
  '请先',
  '登录已失效',
  '当前账号无权',
  '无法连接控制台服务',
  '所选目录中的搜索数据',
  '所选游戏',
  '搜索数据文件',
  '搜索数据上传失败',
  '搜索清单上传失败',
  '搜索数据校验未通过',
  '搜索数据装载未完成',
  '搜索数据尚未准备完成',
  '远程搜索库装载完成但版本标识不符',
  '无法在导出目录保存发布信息',
  '搜索快照生成了意外的空批次',
] as const;

const LOCAL_SAFE_ERROR_PREFIXES = [
  ...D1_SAFE_ERROR_PREFIXES,
  '本地搜索投影已变化',
  '无法写入',
] as const;

const POSTGRES_SAFE_ERROR_PREFIXES = [
  '本地宝可梦搜索投影',
  '宝可梦搜索投影',
] as const;

/** Converts a low-level unit failure into maintainer-facing copy without internal details. */
function sanitizeUnitError(
  unitName: string,
  error: unknown,
  fallback: string,
  safePrefixes: readonly string[],
): Error {
  if (error instanceof Error && safePrefixes.some(prefix => error.message.startsWith(prefix))) {
    return error;
  }
  console.error(`[pokemon-search-publish] ${unitName} failed`, error instanceof Error ? error.name : 'Error');
  return new Error(fallback, { cause: error });
}

/** Builds the default remote target resolver from the runtime's injected publish targets. */
function defaultResolveTarget(targetName: string): PokemonSearchPublishTarget | null {
  const target = getPokemonPublishTarget(targetName);
  return target == null ? null : { connectionString: target.connectionString };
}

/** Loads the Pokémon SQLite export DDL from the desktop virtual module. */
async function defaultLoadExportDdl(): Promise<string> {
  const { default: ddl } = await import('virtual:desktop-search-export-ddl');
  return ddl.pokemon;
}

/** Exports the Pokémon projection into the base and locale package files. */
async function defaultExportSearch(
  connection: string,
  output: string,
  locales: readonly string[],
  ddl: string,
  onFileWritten?: () => Promise<void>,
): Promise<void> {
  const { exportPokemonSearch } = await import('./export-pokemon');
  await exportPokemonSearch(connection, output, locales, ddl, onFileWritten);
}

/** Adapts one nested publication stage to the unit context and progress callbacks. */
function createNestedStageContext(options: {
  key:     SearchActivationUnitKey;
  input:   PokemonSearchPublishUnitInput;
  total:   number | null;
  onSaved: (result: Record<string, unknown>) => void;
  params:  Record<string, unknown>;
}): TaskStageContext {
  /** Normalizes nested progress updates with the stage's known total. */
  function normalize(update: number | TaskProgressUpdate): PokemonSearchPublishUnitProgress | null {
    const value = typeof update === 'number' ? { done: update } : update;
    if (value.done == null) return null;
    const reportedTotal = value.total ?? options.total;
    const total = Math.max(1, Math.floor(reportedTotal ?? value.done));
    return {
      done: Math.min(Math.max(0, Math.floor(value.done)), total),
      total,
    };
  }

  return {
    taskRunId: options.input.taskRunId,
    params:    options.params,
    signal:    options.input.signal,
    async progress(update) {
      const mapped = normalize(update);
      if (mapped) await options.input.reportProgress(options.key, mapped);
    },
    async checkpoint(token, update) {
      const mapped = update == null ? undefined : normalize(update);
      await options.input.checkpoint(options.key, token, mapped ?? undefined);
    },
    async saveResult(result) {
      options.onSaved(result);
    },
  };
}

/** Builds the PostgreSQL projection activation unit for one target. */
function createPostgresUnit(
  input: PokemonSearchPublishUnitInput,
  deps: PokemonSearchPublishTaskDeps,
): SearchActivationUnit {
  return {
    key:   'postgres',
    label: 'PostgreSQL 搜索投影',
    async activate() {
      const localConnection = (deps.readLocalDb ?? readLocalDatabaseUrl)();
      if (localConnection == null || localConnection.trim() === '') {
        throw new Error('请先在设置中填写本地数据库连接。');
      }
      const local = createDb(localConnection);
      const remote = createDb(input.connectionString);
      try {
        const unit = createPokemonPostgresActivationUnit({
          local,
          remote,
          signal:     input.signal,
          onProgress: update => input.reportProgress('postgres', update),
        });
        const result = await unit.activate();
        return {
          ...(typeof result?.dataVersion === 'string' ? { dataVersion: result.dataVersion } : {}),
          ...(typeof result?.releaseHash === 'string' ? { releaseHash: result.releaseHash } : {}),
        };
      } catch (error) {
        if (error instanceof TaskBoundarySignal) throw error;
        throw sanitizeUnitError(
          'postgres',
          error,
          '在线搜索投影发布失败，请检查发布目标后重试。',
          POSTGRES_SAFE_ERROR_PREFIXES,
        );
      } finally {
        await Promise.allSettled([
          local.$client.end({ timeout: 0 }),
          remote.$client.end({ timeout: 0 }),
        ]);
      }
    },
  };
}

/** Builds the D1 snapshot activation unit from the exported SQLite packages. */
function createD1Unit(
  input: PokemonSearchPublishUnitInput,
  deps: PokemonSearchPublishTaskDeps,
): SearchActivationUnit {
  return {
    key:   'd1',
    label: 'D1 快照',
    async activate() {
      const saved: { value: Record<string, unknown> | null } = { value: null };
      const task = createSearchD1PublicationTask('pokemon', deps.loadFtsSql);
      try {
        const params = { game: 'pokemon', directory: input.directory, target: input.target };
        const [stage] = await task.stages(params);
        if (stage == null) throw new Error('无法准备远程搜索快照发布。');
        const preparation = await stage.prepare?.({ taskRunId: input.taskRunId, params });
        const context = createNestedStageContext({
          key:     'd1',
          input,
          total:   preparation?.total ?? stage.total ?? null,
          onSaved: result => { saved.value = result; },
          params,
        });
        await stage.run(context);
        return {
          ...(typeof saved.value?.releaseHash === 'string' ? { releaseHash: saved.value.releaseHash } : {}),
          ...(typeof saved.value?.batches === 'number' ? { batches: saved.value.batches } : {}),
        };
      } catch (error) {
        if (error instanceof TaskBoundarySignal) throw error;
        throw sanitizeUnitError(
          'd1',
          error,
          '远程搜索快照更新失败，请检查登录、权限和网络后重试。',
          D1_SAFE_ERROR_PREFIXES,
        );
      } finally {
        task.cleanup?.(input.taskRunId);
      }
    },
  };
}

/** Builds the remote SQLite package and manifest activation unit. */
function createLocalUnit(input: PokemonSearchPublishUnitInput): SearchActivationUnit {
  return {
    key:   'local',
    label: '本地搜索数据包',
    async activate() {
      const saved: { value: Record<string, unknown> | null } = { value: null };
      const task = createSearchPublicationTask('pokemon', true);
      try {
        const params = { game: 'pokemon', directory: input.directory, target: input.target };
        const [stage] = await task.stages(params);
        if (stage == null) throw new Error('无法准备搜索数据包发布。');
        const context = createNestedStageContext({
          key:     'local',
          input,
          total:   stage.total,
          onSaved: result => { saved.value = result; },
          params,
        });
        await stage.run(context);
        return {
          ...(typeof saved.value?.releaseHash === 'string' ? { releaseHash: saved.value.releaseHash } : {}),
          ...(typeof saved.value?.mode === 'string' ? { mode: saved.value.mode } : {}),
          ...(typeof saved.value?.uploadedObjects === 'number' ? { uploadedObjects: saved.value.uploadedObjects } : {}),
          ...(typeof saved.value?.reusedObjects === 'number' ? { reusedObjects: saved.value.reusedObjects } : {}),
        };
      } catch (error) {
        if (error instanceof TaskBoundarySignal) throw error;
        throw sanitizeUnitError(
          'local',
          error,
          '搜索数据包发布失败，请检查登录、权限和网络后重试。',
          LOCAL_SAFE_ERROR_PREFIXES,
        );
      } finally {
        task.cleanup?.(input.taskRunId);
      }
    },
  };
}

/** Creates the three independently activated Pokémon search units. */
function defaultCreateUnits(
  input: PokemonSearchPublishUnitInput,
  deps: PokemonSearchPublishTaskDeps,
): SearchActivationUnit[] {
  const units: SearchActivationUnit[] = [createPostgresUnit(input, deps)];
  if (input.updateD1) {
    units.push(createD1Unit(input, deps));
  }
  units.push(createLocalUnit(input));
  return units;
}

/** Creates the desktop task that orchestrates one Pokémon remote search library release. */
export function createPokemonSearchPublishTask(
  deps: PokemonSearchPublishTaskDeps = {},
): TaskDefinition {
  let latestReport: PokemonSearchPublishReport | null = null;
  const readSession = deps.readSession ?? readSearchServiceSessionOverride;
  const readLocalDb = deps.readLocalDb ?? readLocalDatabaseUrl;
  const resolveTarget = deps.resolveTarget ?? defaultResolveTarget;
  const loadExportDdl = deps.loadExportDdl ?? defaultLoadExportDdl;
  const exportSearch = deps.exportSearch ?? defaultExportSearch;
  const createUnits = deps.createUnits ?? (input => defaultCreateUnits(input, deps));

  return {
    async stages(rawParams) {
      const game = typeof rawParams.game === 'string' ? rawParams.game : '';
      if (game !== 'pokemon') {
        throw new Error('所选游戏与当前任务不一致，请重新选择游戏。');
      }
      const directory = typeof rawParams.directory === 'string' ? rawParams.directory.trim() : '';
      if (directory === '' || !isAbsolute(directory)) {
        throw new Error('请选择有效的搜索数据导出目录。');
      }
      const targetName = typeof rawParams.target === 'string' ? rawParams.target.trim() : '';
      if (targetName === '') {
        throw new Error('请选择发布目标后再发布。');
      }
      if (readSession()?.cookieHeader == null) {
        throw new Error('请先登录控制台服务，再发布搜索数据。');
      }
      const target = resolveTarget(targetName);
      if (target == null || target.connectionString.trim() === '') {
        throw new Error('发布目标配置不完整，请检查发布目标或重新登录后再发布。');
      }
      const updateD1 = rawParams.uploadToR2 !== true || rawParams.updateD1 !== false;

      const exportStage = createSearchSqliteExportStage({
        directory,
        locales:        pokemonLocale.options,
        readConnection: readLocalDb,
        loadDdl:        loadExportDdl,
        exportTo:       ({ connection, temporary, ddl, onFileWritten }) => exportSearch(
          connection,
          temporary,
          pokemonLocale.options,
          ddl,
          onFileWritten,
        ),
      });

      return [
        exportStage,
        {
          key:          'publish_search_data',
          label:        '发布搜索数据',
          total:        null,
          progressMode: 'unbound',
          resumeMode:   'durable',
          async run(context) {
            const exportedDirectory = join(directory, context.taskRunId);
            const segments = new Map<SearchActivationUnitKey, ProgressSegment>();
            const unitOrder: SearchActivationUnitKey[] = [];

            /** Projects the current unit state into one task progress update. */
            function currentUpdate(): TaskProgressUpdate {
              return {
                done:     unitOrder.reduce((sum, key) => sum + (segments.get(key)?.done ?? 0), 0),
                total:    null,
                segments: unitOrder.map(key => ({ ...segments.get(key)! })),
              };
            }

            /** Persists the latest per-unit segment progress. */
            async function flushProgress() {
              await context.progress(currentUpdate());
            }

            /** Applies one reported unit progress step into its segment. */
            function applySegmentProgress(key: SearchActivationUnitKey, update: PokemonSearchPublishUnitProgress) {
              const segment = segments.get(key);
              if (segment == null) return;
              const total = Math.max(1, Math.floor(update.total));
              segment.total = Math.max(segment.total, total);
              segment.done = Math.min(Math.max(segment.done, Math.floor(update.done)), segment.total);
            }

            const unitInput: PokemonSearchPublishUnitInput = {
              directory:        exportedDirectory,
              target:           targetName,
              connectionString: target.connectionString,
              taskRunId:        context.taskRunId,
              updateD1,
              signal:           context.signal,
              async reportProgress(key, update) {
                applySegmentProgress(key, update);
                await flushProgress();
              },
              async checkpoint(key, token, update) {
                if (update) applySegmentProgress(key, update);
                await context.checkpoint({ unit: key, token }, currentUpdate());
              },
            };

            let units: SearchActivationUnit[];
            try {
              units = createUnits(unitInput);
            } catch (error) {
              console.error('[pokemon-search-publish] activation units could not be prepared', error instanceof Error ? error.name : 'Error');
              throw new Error('无法准备搜索数据发布，请重新导出后重试。', { cause: error });
            }
            for (const unit of units) {
              if (segments.has(unit.key)) continue;
              unitOrder.push(unit.key);
              segments.set(unit.key, { name: unit.label, done: 0, total: 1 });
            }
            await flushProgress();

            const startedAt = Date.now();
            const report = await runSearchActivationUnits(units, {
              interrupt: error => {
                if (error instanceof TaskBoundarySignal) return error;
                if (!context.signal.aborted) return null;
                const reason = context.signal.reason;
                return new TaskBoundarySignal(
                  reason === 'pause' || reason === 'cancel' || reason === 'shutdown' ? reason : 'cancel',
                );
              },
              onOutcome: async outcome => {
                const segment = segments.get(outcome.key);
                if (segment) {
                  segment.total = Math.max(segment.total, 1);
                  segment.done = outcome.status === 'completed'
                    ? segment.total
                    : Math.max(segment.done, 1);
                  segment.color = outcome.status === 'completed' ? 'bg-success' : 'bg-error';
                }
                await flushProgress();
              },
            });

            const releaseHash = report.units
              .map(unit => unit.result.releaseHash)
              .find((value): value is string => typeof value === 'string') ?? null;
            const fullReport: PokemonSearchPublishReport = {
              game:       'pokemon',
              target:     targetName,
              directory:  exportedDirectory,
              releaseHash,
              units:      report.units as PokemonSearchPublishUnitOutcome[],
              completed:  report.completed,
              failed:     report.failed,
              durationMs: Math.max(0, Date.now() - startedAt),
              finishedAt: new Date().toISOString(),
            };
            latestReport = fullReport;
            await context.saveResult(fullReport as unknown as Record<string, unknown>);

            if (report.failed.length > 0) {
              const failedLabels = report.units
                .filter(unit => unit.status === 'failed')
                .map(unit => unit.label);
              const prefix = report.completed.length === 0 ? '搜索数据发布失败' : '部分存储更新失败';
              throw new Error(`${prefix}：${failedLabels.join('、')}。请查看各存储状态后重试。`);
            }
          },
        },
      ];
    },
    result() {
      return (latestReport ?? {}) as unknown as Record<string, unknown>;
    },
    cleanup() {
      latestReport = null;
    },
  };
}
