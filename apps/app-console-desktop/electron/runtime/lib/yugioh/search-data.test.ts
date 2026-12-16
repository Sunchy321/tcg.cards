import { afterAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import type { Card, CardLocalization } from '@tcg-cards/db/schema/shared/yugioh/card';
import { SearchCard, SearchCardLocalization } from '@tcg-cards/db/schema/shared/yugioh/search';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';

import {
  projectYugiohSearchCard,
  projectYugiohSearchLocalization,
  rebuildYugiohSearchData,
} from './search-data';

/** Builds one complete card fact row for projection decoding checks. */
function card(overrides: Partial<typeof Card.$inferSelect> = {}): typeof Card.$inferSelect {
  return {
    id:                      '89631139',
    cid:                     4007,
    password:                '89631139',
    ambit:                   'primary',
    ot:                      1,
    setcode:                 0n,
    typeMain:                ['monster'],
    typeSub:                 ['normal'],
    attack:                  3000,
    defense:                 2500,
    level:                   8,
    race:                    8192,
    attribute:               16,
    legalities:              { ocg: 'legal' },
    primaryImageR2Bucket:    'assets',
    primaryImageR2Key:       'yugioh/card/image/zhs/89631139.webp',
    primaryImageContentType: 'image/webp',
    primaryImageByteSize:    1234,
    primaryImageWidth:       680,
    primaryImageHeight:      1000,
    primaryImageSha256:      'a'.repeat(64),
    primaryImageDeletedAt:   null,
    createdAt:               new Date(0),
    updatedAt:               new Date(0),
    deletedAt:               null,
    ...overrides,
  };
}

/** Builds one complete localization fact row for projection decoding checks. */
function localization(overrides: Partial<typeof CardLocalization.$inferSelect> = {}): typeof CardLocalization.$inferSelect {
  return {
    cardId:       '89631139',
    locale:       'zhs',
    source:       'ygopro',
    name:         '青眼白龙',
    rubyName:     null,
    typeline:     '龙族／通常',
    text:         '传说之龙',
    pendulumText: null,
    createdAt:    new Date(0),
    updatedAt:    new Date(0),
    deletedAt:    null,
    ...overrides,
  };
}

describe('Yu-Gi-Oh search projection decoding', () => {
  test('decodes ordinary monster stats, identity, legalities, and image fields', () => {
    expect(projectYugiohSearchCard(card())).toEqual({
      cardId:             '89631139',
      cid:                4007,
      password:           '89631139',
      ambit:              'primary',
      typeMain:           ['monster'],
      typeSub:            ['normal'],
      attribute:          16,
      race:               8192,
      level:              8,
      rank:               null,
      link:               null,
      scaleLeft:          null,
      scaleRight:         null,
      linkArrows:         0,
      attack:             3000,
      defense:            2500,
      legalities:         { ocg: 'legal' },
      primaryImageR2Key:  'yugioh/card/image/zhs/89631139.webp',
      primaryImageSha256: 'a'.repeat(64),
    });
  });

  test('decodes Xyz rank, Link rating and arrow mask, and Pendulum scales', () => {
    const xyz = projectYugiohSearchCard(card({ typeSub: ['effect', 'xyz'], level: 4, defense: 2000 }));
    expect(xyz).toMatchObject({ level: null, rank: 4, link: null, defense: 2000 });

    const link = projectYugiohSearchCard(card({ typeSub: ['effect', 'link'], level: 4, defense: 0x1ef }));
    expect(link).toMatchObject({ level: null, rank: null, link: 4, linkArrows: 0x1ef, defense: null });

    const scales = (4 << 24) | (6 << 16) | 7;
    const pendulum = projectYugiohSearchCard(card({ typeSub: ['effect', 'pendulum'], level: scales }));
    expect(pendulum).toMatchObject({ level: 7, rank: null, link: null, scaleLeft: 4, scaleRight: 6 });
  });

  test('keeps unknown markers and clears non-applicable or deleted card fields', () => {
    const unknown = projectYugiohSearchCard(card({
      attack:                -2,
      defense:               -2,
      primaryImageDeletedAt: new Date(1),
    }));
    expect(unknown.attack).toBe(-2);
    expect(unknown.defense).toBe(-2);
    expect(unknown.primaryImageR2Key).toBeNull();
    expect(unknown.primaryImageSha256).toBeNull();

    const spell = projectYugiohSearchCard(card({
      typeMain: ['spell'],
      typeSub:  ['normal'],
      level:    8,
      attack:   100,
      defense:  200,
    }));
    expect(spell).toMatchObject({
      level:      null,
      rank:       null,
      link:       null,
      scaleLeft:  null,
      scaleRight: null,
      linkArrows: 0,
      attack:     null,
      defense:    null,
    });
  });

  test('copies localization fields, validates locale, and rejects unsupported locales', () => {
    expect(projectYugiohSearchLocalization(localization({
      locale:       'ja',
      rubyName:     'ルビー',
      pendulumText: '灵摆文本',
    }))).toEqual({
      cardId:       '89631139',
      locale:       'ja',
      source:       'ygopro',
      name:         '青眼白龙',
      rubyName:     'ルビー',
      typeline:     '龙族／通常',
      text:         '传说之龙',
      pendulumText: '灵摆文本',
    });

    expect(() => projectYugiohSearchLocalization(localization({ locale: 'xx' as never }))).toThrow('Unsupported Yu-Gi-Oh! search locale');
  });
});

const connectionString = process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
  ?? process.env.DESKTOP_LOCAL_DATABASE_URL;
const describePostgres = connectionString == null ? describe.skip : describe;
const database = connectionString == null ? null : createDb(connectionString);

afterAll(async () => {
  if (database != null) {
    await database.$client.end({ timeout: 1 });
  }
});

describePostgres('Yu-Gi-Oh search projection rebuild', () => {
  test('rebuilds projected rows, fingerprint, and ready publication metadata', async () => {
    const result = await rebuildYugiohSearchData(database!);
    const [metadata] = await database!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'yugioh'));

    expect(metadata).toMatchObject({
      game:            'yugioh',
      dataVersion:     result.dataVersion,
      pgFingerprint:   result.dataVersion,
      releaseHash:     null,
      schemaVersion:   1,
      ready:           true,
      plannerMetadata: {},
    });

    const [projected] = await database!.select().from(SearchCard)
      .where(eq(SearchCard.cardId, '89631139'));
    expect(projected).toMatchObject({
      cardId:   '89631139',
      level:    8,
      attack:   3000,
      defense:  2500,
      typeMain: ['monster'],
    });
    expect(projected?.legalities).toHaveProperty('ocg');

    const localizations = await database!.select().from(SearchCardLocalization)
      .where(eq(SearchCardLocalization.cardId, '89631139'));
    expect(localizations.length).toBeGreaterThan(0);
    expect(localizations.every(row => typeof row.locale === 'string')).toBe(true);
  }, 30_000);
});
