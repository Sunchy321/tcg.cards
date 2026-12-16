import { getColumns, inArray, isNull, sql } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import { Card, CardLocalization } from '@tcg-cards/db/schema/shared/yugioh/card';
import { SearchCard, SearchCardLocalization } from '@tcg-cards/db/schema/shared/yugioh/search';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import { fingerprintSearchProjection } from '@tcg-cards/db/search-fingerprint';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohLinkArrowMask } from '@tcg-cards/model/yugioh/search/tokens';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';

/** Accepts the existing desktop database without a remote build dependency. */
type SearchDb = ReturnType<typeof createDb>;

/** Card row shape decoded from local Yu-Gi-Oh! facts. */
type ProjectionCard = typeof Card.$inferSelect;

/** Localization row shape decoded from local Yu-Gi-Oh! facts. */
type ProjectionLocalization = typeof CardLocalization.$inferSelect;

const cardBatchSize = 500;
const localizationBatchSize = 1000;

/** Decodes one card fact row into the accelerated search projection shape. */
export function projectYugiohSearchCard(card: ProjectionCard) {
  const typeMain = card.typeMain ?? [];
  const typeSub = card.typeSub ?? [];
  const isMonster = typeMain.includes('monster');
  const isLink = typeSub.includes('link');
  const isXyz = typeSub.includes('xyz');
  const isPendulum = typeSub.includes('pendulum');
  const hasLevel = card.level != null;
  const rating = hasLevel ? card.level! & 0xff : null;

  return {
    cardId:             card.id,
    cid:                card.cid,
    password:           card.password,
    ambit:              card.ambit,
    typeMain,
    typeSub,
    attribute:          card.attribute,
    race:               card.race,
    level:              isMonster && hasLevel && !isLink && !isXyz ? rating : null,
    rank:               isMonster && hasLevel && !isLink && isXyz ? rating : null,
    link:               isMonster && hasLevel && isLink ? rating : null,
    scaleLeft:          isMonster && hasLevel && isPendulum ? (card.level! >>> 24) & 0xff : null,
    scaleRight:         isMonster && hasLevel && isPendulum ? (card.level! >>> 16) & 0xff : null,
    linkArrows:         isMonster && isLink ? (card.defense ?? 0) & yugiohLinkArrowMask : 0,
    attack:             isMonster ? card.attack : null,
    defense:            isMonster && !isLink ? card.defense : null,
    legalities:         card.legalities,
    primaryImageR2Key:  card.primaryImageDeletedAt == null ? card.primaryImageR2Key : null,
    primaryImageSha256: card.primaryImageDeletedAt == null ? card.primaryImageSha256 : null,
  };
}

/** Decodes one localization row and rejects locales outside the game's supported set. */
export function projectYugiohSearchLocalization(localization: ProjectionLocalization) {
  const locale = yugiohLocale.safeParse(localization.locale);
  if (!locale.success) {
    throw new Error(`Unsupported Yu-Gi-Oh! search locale: ${localization.locale}`);
  }

  return {
    cardId:       localization.cardId,
    locale:       locale.data,
    source:       localization.source,
    name:         localization.name,
    rubyName:     localization.rubyName,
    typeline:     localization.typeline,
    text:         localization.text,
    pendulumText: localization.pendulumText,
  };
}

/** Writes one card batch and clears soft-delete markers for the rebuilt rows. */
async function writeCardBatch(tx: Parameters<Parameters<SearchDb['transaction']>[0]>[0], rows: ReturnType<typeof projectYugiohSearchCard>[]) {
  if (rows.length === 0) {
    return;
  }

  const now = new Date();
  const values = rows.map(row => ({ ...row, updatedAt: now, deletedAt: null }));
  const { cardId: _cardId, createdAt: _createdAt, ...updates } = getColumns(SearchCard);

  await tx.insert(SearchCard).values(values).onConflictDoUpdate({
    target: SearchCard.cardId,
    set:    {
      ...Object.fromEntries(
        Object.keys(updates)
          .filter(key => key !== 'updatedAt' && key !== 'deletedAt')
          .map(key => [key, sql`excluded.${sql.identifier(updates[key as keyof typeof updates]!.name)}`]),
      ),
      updatedAt: now,
      deletedAt: null,
    },
  });
}

/** Writes one localization batch and clears soft-delete markers for the rebuilt rows. */
async function writeLocalizationBatch(
  tx: Parameters<Parameters<SearchDb['transaction']>[0]>[0],
  rows: ReturnType<typeof projectYugiohSearchLocalization>[],
) {
  if (rows.length === 0) {
    return;
  }

  const now = new Date();
  const values = rows.map(row => ({ ...row, updatedAt: now, deletedAt: null }));
  const { cardId: _cardId, locale: _locale, source: _source, createdAt: _createdAt, ...updates } = getColumns(SearchCardLocalization);

  await tx.insert(SearchCardLocalization).values(values).onConflictDoUpdate({
    target: [SearchCardLocalization.cardId, SearchCardLocalization.locale, SearchCardLocalization.source],
    set:    {
      ...Object.fromEntries(
        Object.keys(updates)
          .filter(key => key !== 'updatedAt' && key !== 'deletedAt')
          .map(key => [key, sql`excluded.${sql.identifier(updates[key as keyof typeof updates]!.name)}`]),
      ),
      updatedAt: now,
      deletedAt: null,
    },
  });
}

/** Rebuilds the PostgreSQL Yu-Gi-Oh! search projection and its publication metadata. */
export async function rebuildYugiohSearchData(database: SearchDb): Promise<{ dataVersion: string }> {
  return database.transaction(async tx => {
    // Serialize full rebuilds so projection rows and metadata move together.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('yugioh.search-data'))`);
    const now = new Date();
    await tx.update(SearchCard).set({ deletedAt: now, updatedAt: now }).where(isNull(SearchCard.deletedAt));
    await tx.update(SearchCardLocalization).set({ deletedAt: now, updatedAt: now })
      .where(isNull(SearchCardLocalization.deletedAt));

    const cards = await tx.select().from(Card).where(isNull(Card.deletedAt)).orderBy(Card.id);
    for (let offset = 0; offset < cards.length; offset += cardBatchSize) {
      const batch = cards.slice(offset, offset + cardBatchSize);
      const cardIds = batch.map(card => card.id);
      const localizations = await tx.select().from(CardLocalization)
        .where(inArray(CardLocalization.cardId, cardIds))
        .orderBy(CardLocalization.cardId, CardLocalization.locale, CardLocalization.source);
      const activeLocalizations = localizations.filter(localization => localization.deletedAt == null);
      const projectedLocalizations = activeLocalizations.map(projectYugiohSearchLocalization);

      await writeCardBatch(tx, batch.map(projectYugiohSearchCard));
      for (let index = 0; index < projectedLocalizations.length; index += localizationBatchSize) {
        await writeLocalizationBatch(
          tx,
          projectedLocalizations.slice(index, index + localizationBatchSize),
        );
      }
    }

    const activeCards = await tx.select().from(SearchCard)
      .where(isNull(SearchCard.deletedAt))
      .orderBy(SearchCard.cardId);
    const activeLocalizations = await tx.select().from(SearchCardLocalization)
      .where(isNull(SearchCardLocalization.deletedAt))
      .orderBy(SearchCardLocalization.cardId, SearchCardLocalization.locale, SearchCardLocalization.source);
    const pgFingerprint = fingerprintSearchProjection([
      ['cards', activeCards],
      ['localizations', activeLocalizations],
    ]);
    const dataVersion = pgFingerprint;
    const metadata = {
      game:            'yugioh',
      dataVersion,
      pgFingerprint,
      releaseHash:     null,
      schemaVersion:   LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh,
      ready:           true,
      plannerMetadata: {},
      updatedAt:       new Date(),
    };

    await tx.insert(SearchPublicationMetadata).values(metadata).onConflictDoUpdate({
      target: SearchPublicationMetadata.game,
      set:    {
        dataVersion:     metadata.dataVersion,
        pgFingerprint:   metadata.pgFingerprint,
        releaseHash:     metadata.releaseHash,
        schemaVersion:   metadata.schemaVersion,
        ready:           metadata.ready,
        plannerMetadata: metadata.plannerMetadata,
        updatedAt:       metadata.updatedAt,
      },
    });

    return { dataVersion };
  }, { isolationLevel: 'repeatable read' });
}
