import { and, eq, inArray, sql } from 'drizzle-orm';

import { ExtractedCard, ExtractedCardTag, LegalityClassificationPoolMember } from '@tcg-cards/db/schema/local/hearthstone';
import { Tag } from '@tcg-cards/db/schema/shared/hearthstone/tag';

import type { LocalDb } from '../hearthstone/hsdata-local-db';

const battlegroundsTagNames = ['IS_BACON_POOL_SPELL', 'BACON_HERO_CAN_BE_DRAFTED'] as const;

/** One imported raw tag used to identify a Battlegrounds client pool. */
export type BattlegroundsPoolTagRow = {
  cardId:   string;
  tagName:  string | null;
  tagValue: number;
};

/** Direct Battlegrounds client markers and current manual-list membership for one card. */
export type HearthstonePoolCardFact = {
  battlegroundsTavernSpell:   boolean;
  battlegroundsHeroDraftable: boolean;
  classificationPoolIds:      ReadonlySet<string>;
};

/** Normalizes imported tag rows into boolean rule fields, defaulting absent markers to false. */
export function battlegroundsPoolFacts(
  rows: BattlegroundsPoolTagRow[],
  cardIds: Iterable<string> = [],
): Record<string, Pick<HearthstonePoolCardFact, 'battlegroundsTavernSpell' | 'battlegroundsHeroDraftable'>> {
  const factsByCard = Object.fromEntries([...new Set(cardIds)].map(cardId => [cardId, {
    battlegroundsTavernSpell:   false,
    battlegroundsHeroDraftable: false,
  }])) as Record<string, Pick<HearthstonePoolCardFact, 'battlegroundsTavernSpell' | 'battlegroundsHeroDraftable'>>;

  for (const row of rows) {
    if (row.tagName !== battlegroundsTagNames[0] && row.tagName !== battlegroundsTagNames[1]) {
      continue;
    }
    const facts = factsByCard[row.cardId] ??= { battlegroundsTavernSpell: false, battlegroundsHeroDraftable: false };
    if (row.tagName === battlegroundsTagNames[0]) {
      facts.battlegroundsTavernSpell = row.tagValue === 1;
    } else {
      facts.battlegroundsHeroDraftable = row.tagValue === 1;
    }
  }
  return factsByCard;
}

/** Loads current list membership and one selected patch's Battlegrounds markers for a card batch. */
export async function loadHearthstonePoolFacts(
  db: LocalDb,
  cardIds: string[],
  buildNumber?: number,
  onQuery?: () => void,
  membershipSnapshot?: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Record<string, HearthstonePoolCardFact>> {
  if (cardIds.length === 0) {
    return {};
  }
  let tagRows: BattlegroundsPoolTagRow[] = [];
  if (buildNumber != null) {
    onQuery?.();
    tagRows = await db.select({
      cardId:   ExtractedCard.cardId,
      tagName:  Tag.rawName,
      tagValue: ExtractedCardTag.tagValue,
    }).from(ExtractedCardTag)
      .innerJoin(ExtractedCard, eq(ExtractedCard.id, ExtractedCardTag.snapshotId))
      .innerJoin(Tag, eq(Tag.enumId, ExtractedCardTag.tagId))
      .where(and(
        inArray(ExtractedCard.cardId, cardIds),
        sql`${ExtractedCard.buildNumbers} @> ARRAY[${buildNumber}]::integer[]`,
        inArray(Tag.rawName, [...battlegroundsTagNames]),
      ));
  }

  const directFacts = battlegroundsPoolFacts(tagRows, cardIds);
  const poolIdsByCard = new Map(cardIds.map(cardId => [cardId, new Set(membershipSnapshot?.get(cardId) ?? [])]));
  if (membershipSnapshot == null) {
    onQuery?.();
    const members = await db.select({
      cardId: LegalityClassificationPoolMember.cardId,
      poolId: LegalityClassificationPoolMember.poolId,
    }).from(LegalityClassificationPoolMember)
      .where(inArray(LegalityClassificationPoolMember.cardId, cardIds));
    for (const member of members) {
      poolIdsByCard.get(member.cardId)?.add(member.poolId);
    }
  }
  return Object.fromEntries(cardIds.map(cardId => [cardId, {
    ...directFacts[cardId]!,
    classificationPoolIds: poolIdsByCard.get(cardId)!,
  }]));
}
