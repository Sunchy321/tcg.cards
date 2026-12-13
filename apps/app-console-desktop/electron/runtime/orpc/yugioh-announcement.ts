import { ORPCError } from '@orpc/server';
import { and, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Card, CardLocalization as L } from '@tcg-cards/db/schema/local/yugioh';
import { announcement } from '@tcg-cards/model/yugioh/schema/announcement';
import { getYugiohLocalDb } from '../lib/yugioh/yugioh-local-db';
import { AnnouncementError } from '../lib/yugioh/announcement';
import * as workflow from '../lib/yugioh/announcement-workflow';
import { os } from './index';

const byId = z.object({ id: z.uuid() });

/** Reports invalid dates, links and row numbers without exposing schema paths. */
function parseNotice(value: unknown) {
  const result = announcement.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const issue = result.error.issues[0]!;
  const [field, index] = issue.path;
  const message = field === 'items'
    ? '第 ' + (Number(index) + 1) + ' 条：请检查卡牌码、赛制、禁限状态或非负整数积分及生效日期'
    : field === 'link' ? '请检查原文链接' : '请检查公告来源、名称、日期、生效日期及录入方式';
  throw new ORPCError('BAD_REQUEST', { message: field == null ? issue.message : message });
}

/** Preserves actionable replay errors over the desktop RPC bridge. */
async function edit<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ORPCError) {
      throw error;
    }
    if (error instanceof AnnouncementError) {
      throw new ORPCError('BAD_REQUEST', { message: error.message });
    }
    throw error;
  }
}

/** Searches active translations and exact card codes for the shared card picker. */
function findCards(filter: string | string[]) {
  return getYugiohLocalDb().select({
    cardId: Card.id,
    nameZh: sql<string | null>`min(${L.name}) filter (where ${L.locale} = 'zhs')`,
    nameEn: sql<string | null>`coalesce(min(${L.name}) filter (where ${L.locale} = 'ja'), min(${L.name}) filter (where ${L.locale} = 'en'))`,
    set:    sql<null>`null`,
    type:   sql<null>`null`,
  }).from(Card).leftJoin(L, and(eq(Card.id, L.cardId), isNull(L.deletedAt)))
    .where(and(isNull(Card.deletedAt), typeof filter === 'string'
      ? or(eq(Card.id, filter), ilike(L.name, '%' + filter + '%'))
      : inArray(Card.id, filter)))
    .groupBy(Card.id).orderBy(Card.id).limit(typeof filter === 'string' ? 30 : filter.length);
}

export const yugiohAnnouncementRouter = {
  list:             os.handler(() => workflow.list(getYugiohLocalDb())),
  get:              os.input(byId).handler(({ input }) => workflow.get(getYugiohLocalDb(), input.id)),
  create:           os.input(z.unknown()).handler(({ input }) => edit(() => workflow.save(getYugiohLocalDb(), parseNotice(input)))),
  update:           os.input(byId.passthrough()).handler(({ input }) => edit(() => workflow.save(getYugiohLocalDb(), parseNotice(input), input.id))),
  remove:           os.input(byId).handler(({ input }) => workflow.remove(getYugiohLocalDb(), input.id)),
  apply:            os.input(z.object({ dryRun: z.literal(false) })).handler(() => edit(() => workflow.apply(getYugiohLocalDb()))),
  searchCards:      os.input(z.object({ q: z.string().trim().min(1) })).handler(({ input }) => findCards(input.q)),
  resolveCardNames: os.input(z.object({ cardIds: z.array(z.string()) })).handler(({ input }) => findCards(input.cardIds)),
};
