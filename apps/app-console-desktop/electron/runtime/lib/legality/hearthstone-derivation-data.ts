import { asc, eq, inArray } from 'drizzle-orm';

import { Entity, LegalityDerivationRelation, Set as HearthstoneSet } from '@tcg-cards/db/schema/local/hearthstone';
import type { Config } from '@tcg-cards/model/legality/config';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { attachHearthstonePoolFacts, currentHearthstoneFacts, hearthstoneFactsAtPatches, type HearthstoneEntityFact } from './bulk';
import type { HearthstoneLegalityHistory, HistoryQueryTracking } from './hearthstone-history-data';
import { calculateHearthstoneDerivation, type DerivationCard } from './hearthstone-derivation';
import { loadHearthstonePoolFacts } from './hearthstone-pool-facts';

/** Lists the saved relations in a stable order for editing and reporting. */
export function readDerivationRelations(database: LocalDb) {
  const table = LegalityDerivationRelation;
  return database.select().from(table).orderBy(asc(table.sourceCardId), asc(table.targetCardId), asc(table.formatId));
}

/** Prepares the same path facts for a trial and for all pages of a full calculation. */
export async function loadHearthstoneDerivation(
  database: LocalDb,
  config: Config,
  availableFormats: string[],
  history: HearthstoneLegalityHistory,
  tracking?: HistoryQueryTracking,
  membership?: ReadonlyMap<string, ReadonlySet<string>>,
) {
  const onQuery = tracking?.onQuery;
  onQuery?.();
  const relations = await readDerivationRelations(database);
  const cardIds = [...new Set(relations.flatMap(relation => [relation.sourceCardId, relation.targetCardId]))];
  const cards = new Map<string, DerivationCard>();
  const currentBuild = history.latestImportedBuildNumber;
  if (currentBuild != null) {
    const batchSize = 1_000;
    for (let index = 0; index < cardIds.length; index += batchSize) {
      const ids = cardIds.slice(index, index + batchSize);
      onQuery?.();
      const entities = await database.select({
        cardId:       Entity.cardId,
        version:      Entity.version,
        set:          Entity.set,
        type:         Entity.type,
        inBobsTavern: Entity.inBobsTavern,
        collectible:  Entity.collectible,
        rarity:       Entity.rarity,
        releaseDate:  HearthstoneSet.releaseDate,
      }).from(Entity)
        .leftJoin(HearthstoneSet, eq(HearthstoneSet.setId, Entity.set))
        .where(inArray(Entity.cardId, ids));
      const byCard = new Map<string, HearthstoneEntityFact[]>();
      for (const entity of entities) {
        const rows = byCard.get(entity.cardId) ?? [];
        rows.push(entity);
        byCard.set(entity.cardId, rows);
      }
      const poolFacts = await loadHearthstonePoolFacts(database, ids, history.patchByFormat.battlegrounds ?? currentBuild, onQuery, membership);
      for (const [cardId, rows] of byCard) {
        if (!rows.some(row => row.version.includes(currentBuild))) {
          continue;
        }
        const { facts, formatFactsByFormat } = attachHearthstonePoolFacts({
          ...history.formatFacts,
          ...currentHearthstoneFacts(cardId, rows, currentBuild),
        }, hearthstoneFactsAtPatches(cardId, history.patchByFormat, history.formatFacts, rows), poolFacts[cardId]!);
        cards.set(cardId, { facts, byFormat: formatFactsByFormat });
      }
    }
  }
  return calculateHearthstoneDerivation(config, availableFormats, relations.map(({ sourceCardId, targetCardId, formatId }) => ({
    sourceCardId,
    targetCardId,
    formatId,
  })), cards);
}
