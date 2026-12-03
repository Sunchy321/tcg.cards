import { z } from 'zod';
import { count, isNotNull } from 'drizzle-orm';

import {
  Card,
  CardLocalization,
  CardPart,
  CardPartLocalization,
  CardLocalizationAuthority,
  MtgchScryfallCard,
  MtgchZhsCard,
  MtgchZhsFlavor,
  MtgchZhsOracle,
  MtgchZhsRuling,
  MtgchZhsSet,
  MtgchZhsType,
  MtgjsonSet,
  NameRuby,
  Print,
  PrintPart,
  SearchCard,
  SearchCardPart,
  SearchCardPartLocalization,
  SearchCost,
  ScryfallCard,
  ScryfallRuling,
  ScryfallSet,
} from '@tcg-cards/db/schema/local/magic';

import { createDefinition } from '#task/definition';
import { getLocalDb } from '../../../hearthstone/hsdata-local-db';

/** Stable task type for permanently removing soft-deleted Magic rows. */
export const magicPurgeTaskType = 'magic_purge';

const rowCounts = z.object({
  cards:                       z.number(),
  cardLocalizations:           z.number(),
  cardParts:                   z.number(),
  cardPartLocalizations:       z.number(),
  prints:                      z.number(),
  printParts:                  z.number(),
  searchCards:                 z.number(),
  searchCardParts:             z.number(),
  searchCardPartLocalizations: z.number(),
  searchCosts:                 z.number(),
  scryfallCards:               z.number(),
  scryfallSets:                z.number(),
  scryfallRulings:             z.number(),
  mtgchScryfallCards:          z.number(),
  mtgchZhsCards:               z.number(),
  mtgchZhsOracles:             z.number(),
  mtgchZhsFlavors:             z.number(),
  mtgchZhsRulings:             z.number(),
  mtgchZhsSets:                z.number(),
  mtgchZhsTypes:               z.number(),
  mtgjsonSets:                 z.number(),
  nameRubies:                  z.number(),
  localizationAuthorities:     z.number(),
});

const output = z.object({
  resultKind:      z.literal('purge'),
  dryRun:          z.boolean(),
  deletedRowCount: z.number(),
  counts:          rowCounts,
});

/** Counts matching rows for a preview or deletes them and returns the affected row count. */
async function countOrDeleteRows(
  dryRun: boolean,
  countQuery: () => PromiseLike<{ count: number }[]>,
  deleteQuery: () => PromiseLike<unknown[]>,
): Promise<number> {
  if (dryRun) {
    const [row] = await countQuery();
    return Number(row?.count ?? 0);
  }

  return (await deleteQuery()).length;
}

/** Permanently removes soft-deleted rows from Magic's local data tables. */
export const magicPurgeTaskDefinition = createDefinition(magicPurgeTaskType, { version: '2026-11-27:v1' })
  .scope(z.object({}), {
    type:    'purge' as const,
    resolve: () => ({ key: 'magic:purge', snapshot: {} }),
  })
  .input(z.strictObject({ dryRun: z.boolean().optional() }))
  .output(output)
  .context({
    init: input => ({ dryRun: input.dryRun ?? false }),
  })
  .stage('cleaning_deleted_rows', { label: '清理已删除行', progressMode: 'simple' })
  .handler(async ({ ctx }) => {
    // These rows are already hidden from normal reads; removing them releases storage retained by soft-delete history.
    const counts = await getLocalDb().transaction(async tx => ({
      cards: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(Card).where(isNotNull(Card.deletedAt)),
        () => tx.delete(Card).where(isNotNull(Card.deletedAt)).returning({ id: Card.cardId }),
      ),
      cardLocalizations: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(CardLocalization).where(isNotNull(CardLocalization.deletedAt)),
        () => tx.delete(CardLocalization).where(isNotNull(CardLocalization.deletedAt)).returning({ id: CardLocalization.cardId }),
      ),
      cardParts: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(CardPart).where(isNotNull(CardPart.deletedAt)),
        () => tx.delete(CardPart).where(isNotNull(CardPart.deletedAt)).returning({ id: CardPart.cardId }),
      ),
      cardPartLocalizations: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(CardPartLocalization).where(isNotNull(CardPartLocalization.deletedAt)),
        () => tx.delete(CardPartLocalization).where(isNotNull(CardPartLocalization.deletedAt)).returning({ id: CardPartLocalization.cardId }),
      ),
      prints: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(Print).where(isNotNull(Print.deletedAt)),
        () => tx.delete(Print).where(isNotNull(Print.deletedAt)).returning({ id: Print.cardId }),
      ),
      printParts: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(PrintPart).where(isNotNull(PrintPart.deletedAt)),
        () => tx.delete(PrintPart).where(isNotNull(PrintPart.deletedAt)).returning({ id: PrintPart.cardId }),
      ),
      searchCards: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(SearchCard).where(isNotNull(SearchCard.deletedAt)),
        () => tx.delete(SearchCard).where(isNotNull(SearchCard.deletedAt)).returning({ id: SearchCard.cardId }),
      ),
      searchCardParts: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(SearchCardPart).where(isNotNull(SearchCardPart.deletedAt)),
        () => tx.delete(SearchCardPart).where(isNotNull(SearchCardPart.deletedAt)).returning({ id: SearchCardPart.cardId }),
      ),
      searchCardPartLocalizations: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(SearchCardPartLocalization).where(isNotNull(SearchCardPartLocalization.deletedAt)),
        () => tx.delete(SearchCardPartLocalization).where(isNotNull(SearchCardPartLocalization.deletedAt)).returning({ id: SearchCardPartLocalization.cardId }),
      ),
      searchCosts: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(SearchCost).where(isNotNull(SearchCost.deletedAt)),
        () => tx.delete(SearchCost).where(isNotNull(SearchCost.deletedAt)).returning({ id: SearchCost.cost }),
      ),
      scryfallCards: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(ScryfallCard).where(isNotNull(ScryfallCard.deletedAt)),
        () => tx.delete(ScryfallCard).where(isNotNull(ScryfallCard.deletedAt)).returning({ id: ScryfallCard.cardId }),
      ),
      scryfallSets: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(ScryfallSet).where(isNotNull(ScryfallSet.deletedAt)),
        () => tx.delete(ScryfallSet).where(isNotNull(ScryfallSet.deletedAt)).returning({ id: ScryfallSet.setId }),
      ),
      scryfallRulings: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(ScryfallRuling).where(isNotNull(ScryfallRuling.deletedAt)),
        () => tx.delete(ScryfallRuling).where(isNotNull(ScryfallRuling.deletedAt)).returning({ id: ScryfallRuling.id }),
      ),
      mtgchScryfallCards: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchScryfallCard).where(isNotNull(MtgchScryfallCard.deletedAt)),
        () => tx.delete(MtgchScryfallCard).where(isNotNull(MtgchScryfallCard.deletedAt)).returning({ id: MtgchScryfallCard.cardId }),
      ),
      mtgchZhsCards: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsCard).where(isNotNull(MtgchZhsCard.deletedAt)),
        () => tx.delete(MtgchZhsCard).where(isNotNull(MtgchZhsCard.deletedAt)).returning({ id: MtgchZhsCard.cardId }),
      ),
      mtgchZhsOracles: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsOracle).where(isNotNull(MtgchZhsOracle.deletedAt)),
        () => tx.delete(MtgchZhsOracle).where(isNotNull(MtgchZhsOracle.deletedAt)).returning({ id: MtgchZhsOracle.faceOracleId }),
      ),
      mtgchZhsFlavors: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsFlavor).where(isNotNull(MtgchZhsFlavor.deletedAt)),
        () => tx.delete(MtgchZhsFlavor).where(isNotNull(MtgchZhsFlavor.deletedAt)).returning({ id: MtgchZhsFlavor.flavorId }),
      ),
      mtgchZhsRulings: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsRuling).where(isNotNull(MtgchZhsRuling.deletedAt)),
        () => tx.delete(MtgchZhsRuling).where(isNotNull(MtgchZhsRuling.deletedAt)).returning({ id: MtgchZhsRuling.ruling }),
      ),
      mtgchZhsSets: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsSet).where(isNotNull(MtgchZhsSet.deletedAt)),
        () => tx.delete(MtgchZhsSet).where(isNotNull(MtgchZhsSet.deletedAt)).returning({ id: MtgchZhsSet.setId }),
      ),
      mtgchZhsTypes: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgchZhsType).where(isNotNull(MtgchZhsType.deletedAt)),
        () => tx.delete(MtgchZhsType).where(isNotNull(MtgchZhsType.deletedAt)).returning({ id: MtgchZhsType.typeName }),
      ),
      mtgjsonSets: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(MtgjsonSet).where(isNotNull(MtgjsonSet.deletedAt)),
        () => tx.delete(MtgjsonSet).where(isNotNull(MtgjsonSet.deletedAt)).returning({ id: MtgjsonSet.setId }),
      ),
      nameRubies: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(NameRuby).where(isNotNull(NameRuby.deletedAt)),
        () => tx.delete(NameRuby).where(isNotNull(NameRuby.deletedAt)).returning({ id: NameRuby.name }),
      ),
      localizationAuthorities: await countOrDeleteRows(
        ctx.dryRun,
        () => tx.select({ count: count() }).from(CardLocalizationAuthority).where(isNotNull(CardLocalizationAuthority.deletedAt)),
        () => tx.delete(CardLocalizationAuthority).where(isNotNull(CardLocalizationAuthority.deletedAt)).returning({ id: CardLocalizationAuthority.cardId }),
      ),
    }));

    return {
      resultKind:      'purge' as const,
      dryRun:          ctx.dryRun,
      deletedRowCount: Object.values(counts).reduce((total, count) => total + count, 0),
      counts,
    };
  })
  .build();
