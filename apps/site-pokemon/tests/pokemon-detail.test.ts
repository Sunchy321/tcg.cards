import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { createDb } from '@tcg-cards/db';
import {
  AssetImage,
  Card,
  CardImageAssociation,
  CardImageSourceFile,
  CardImageTarget,
  CardLocalization,
  Print,
  Set as PokemonSet,
  SetLocalization,
  Species,
  SpeciesForm,
  SpeciesLocalization,
} from '@tcg-cards/db/schema/remote/pokemon';
import {
  cardDetail,
  cardFuzzyInput,
  cardFuzzyResult,
  cardDetailInput,
  printDetail,
  printDetailInput,
} from '@tcg-cards/model/pokemon/detail';
import { cardImageKey } from '@tcg-cards/shared/pokemon/card-image';

import {
  PokemonDetailNotFoundError,
  readPokemonCardDetail,
  readPokemonCardFuzzy,
  readPokemonPrintDetail,
  toFullImageResources,
} from '../server/utils/pokemon-detail';
import { handleCardDetailQuery, handlePrintDetailQuery, PokemonHttpError } from '../server/utils/pokemon-http';

const testDatabase = process.env.PTCG_DETAIL_TEST_DATABASE_URL
  ?? process.env.PTCG_PROJECTION_TEST_DATABASE_URL
  ?? process.env.PTCG_CARDCORPUS_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;

const assetBaseUrl = 'https://asset.example';
const cardId = 'test-card';
const defaultSha = 'a'.repeat(64);
const finishSha = 'b'.repeat(64);
const defaultKey = cardImageKey(defaultSha, 'avif');
const finishKey = cardImageKey(finishSha, 'avif');
const defaultSourcePictureId = '1'.repeat(32);
const finishSourcePictureId = '2'.repeat(32);
const defaultTargetId = '00000000-0000-4000-8000-000000000001';
const finishTargetId = '00000000-0000-4000-8000-000000000002';

/** Truncates every table touched by the isolated detail samples. */
const cleanTables = `TRUNCATE
  pokemon.species_localizations,
  pokemon.species_forms,
  pokemon.species,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards,
  pokemon_data.card_image_targets,
  pokemon_data.card_image_source_files,
  pokemon_data.asset_images,
  pokemon_data.card_image_source_variants,
  pokemon_app.card_image_associations
  CASCADE`;

/** Seeds an isolated sample card with two prints, both characters, species and image resources. */
async function seedCardDetailSample() {
  const db = database!;
  await db.insert(Card).values({
    cardId,
    kind:       'pokemon',
    hp:         60,
    types:      ['Lightning'],
    abilities:  [{ label: 'Ability' }],
    attacks:    [{ label: null, cost: ['Lightning'], damage: '20' }],
    weakness:   [{ type: 'Fighting', value: '×2' }],
    resistance: [],
    retreat:    1,
  });

  await db.insert(CardLocalization).values([
    {
      cardId,
      locale:      'en',
      name:        'Test Mouse',
      abilities:   [{ name: 'Static', text: 'English ability text.' }],
      attacks:     [{ name: 'Quick Attack', text: 'English attack text.' }],
      effect:      ['English effect.'],
      rules:       [{ label: 'Rule', text: 'English rule text.' }],
      evolvesFrom: null,
    },
    {
      cardId,
      locale:      'ja',
      name:        'テストねずみ',
      abilities:   [{ name: 'せいでんき', text: 'Japanese ability text.' }],
      attacks:     [{ name: 'でんげき', text: 'Japanese attack text.' }],
      effect:      [],
      rules:       [],
      evolvesFrom: null,
    },
  ]);

  await db.insert(PokemonSet).values([
    {
      setId:       'english/test-set',
      code:        'TST',
      type:        'core',
      name:        'Test Set',
      printedSize: 10,
      releaseDate: '2024-01-01',
      langs:       ['en'],
      boosters:    null,
    },
    {
      setId:       'japanese/test-set',
      code:        'JP-TST',
      type:        'core',
      name:        'Japanese Test Set',
      printedSize: 10,
      releaseDate: '2023-06-01',
      langs:       ['ja'],
      boosters:    null,
    },
  ]);
  await db.insert(SetLocalization).values([
    { setId: 'english/test-set', lang: 'en', name: 'Test Set' },
    { setId: 'japanese/test-set', lang: 'ja', name: 'テストセット' },
  ]);

  await db.insert(Print).values([
    {
      cardId,
      set:            'english/test-set',
      number:         '001/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      regulationMark: 'G',
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        ['Test Artist'],
      illustrationId: 'illus-1',
      species:        [{ id: 25, forms: ['default'] }],
      printedText:    null,
      counterparts:   [],
      finishes:       ['non_holo', 'reverse_holo'],
      image:          defaultSourcePictureId,
      finishImages:   { reverse_holo: finishSourcePictureId },
    },
    {
      cardId,
      set:            'japanese/test-set',
      number:         '001/010',
      lang:           'ja',
      releaseDate:    '2023-06-01',
      rarity:         'Common',
      regulationMark: null,
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        ['Test Artist'],
      illustrationId: 'illus-1',
      species:        [{ id: 25, forms: ['default'] }],
      printedText:    null,
      counterparts:   [],
      finishes:       ['non_holo'],
      image:          null,
      finishImages:   {},
    },
  ]);

  await db.insert(Species).values({
    dex:        25,
    name:       'Pikachu',
    generation: 1,
    category:   'Mouse Pokémon',
    family:     'Pikachu family',
    types:      ['Electric'],
  });
  await db.insert(SpeciesForm).values({
    dex:        25,
    id:         'default',
    name:       'Pikachu',
    category:   null,
    generation: 1,
  });
  await db.insert(SpeciesLocalization).values([
    { dex: 25, locale: 'en', name: 'Pikachu' },
    { dex: 25, locale: 'ja', name: 'ピカチュウ' },
  ]);

  await db.insert(AssetImage).values([
    {
      key:      defaultKey,
      format:   'avif',
      source:   'cardcorpus',
      sha256:   defaultSha,
      width:    600,
      height:   825,
      byteSize: 12345,
    },
    {
      key:      finishKey,
      format:   'avif',
      source:   'cardcorpus',
      sha256:   finishSha,
      width:    600,
      height:   825,
      byteSize: 23456,
    },
  ]);
  await db.insert(CardImageSourceFile).values([
    {
      sourcePictureId: defaultSourcePictureId,
      assetKey:        defaultKey,
      sourceUrl:       'https://img.example/default.avif',
    },
    {
      sourcePictureId: finishSourcePictureId,
      assetKey:        finishKey,
      sourceUrl:       'https://img.example/finish.avif',
    },
  ]);
  await db.insert(CardImageTarget).values([
    {
      id:              defaultTargetId,
      sourceSetId:     'english/test-set',
      sourceCardId:    '001',
      sourceVariantId: 'non-holo',
      slotKind:        'default',
      finish:          null,
      printCardId:     cardId,
      printSet:        'english/test-set',
      printNumber:     '001/010',
      printLang:       'en',
      sourcePictureId: defaultSourcePictureId,
      active:          true,
    },
    {
      id:              finishTargetId,
      sourceSetId:     'english/test-set',
      sourceCardId:    '001',
      sourceVariantId: 'reverse-holo',
      slotKind:        'finish',
      finish:          'reverse_holo',
      printCardId:     cardId,
      printSet:        'english/test-set',
      printNumber:     '001/010',
      printLang:       'en',
      sourcePictureId: finishSourcePictureId,
      active:          true,
    },
  ]);
  await db.insert(CardImageAssociation).values([
    { targetId: defaultTargetId, manualAssetKey: null, sourcePictureId: defaultSourcePictureId },
    { targetId: finishTargetId, manualAssetKey: null, sourcePictureId: finishSourcePictureId },
  ]);
}

beforeEach(async () => {
  if (!database) return;
  await database.$client.unsafe(cleanTables);
  await seedCardDetailSample();
});

afterAll(async () => {
  await database?.$client.end({ timeout: 1 }).catch(() => {});
});

describe('Pokémon detail queries', () => {
  test.skipIf(!database)('aggregates card, print, set, species, versions, locales, keys and links', async () => {
    const result = await readPokemonCardFuzzy(database!, { cardId, locale: 'en' });
    const parsed = cardFuzzyResult.parse(result);

    expect(parsed.card.cardId).toBe(cardId);
    expect(parsed.localization?.name).toBe('Test Mouse');
    expect(parsed.print.number).toBe('001/010');
    expect(parsed.print.lang).toBe('en');
    expect(parsed.set.setId).toBe('english/test-set');
    expect(parsed.set.localization).toEqual([{ lang: 'en', name: 'Test Set' }]);
    expect(parsed.species).toHaveLength(1);
    expect(parsed.species[0]).toMatchObject({
      dex:          25,
      name:         'Pikachu',
      forms:        [{ id: 'default', name: 'Pikachu' }],
      localization: [{ dex: 25, locale: 'en', name: 'Pikachu' }, { dex: 25, locale: 'ja', name: 'ピカチュウ' }],
    });
    expect(parsed.versions).toHaveLength(2);
    expect(parsed.versions.map(version => version.set)).toEqual([
      'english/test-set',
      'japanese/test-set',
    ]);
    expect(parsed.versions.find(version => version.set === 'english/test-set')).toMatchObject({
      setName:        'Test Set',
      setCode:        'TST',
      setReleaseDate: '2024-01-01',
      number:         '001/010',
      lang:           'en',
      rarity:         'Common',
      stamp:          null,
      illustrationId: 'illus-1',
      finishes:       ['non_holo', 'reverse_holo'],
    });
    expect(parsed.locales).toEqual([
      { locale: 'en', text: true, print: true },
      { locale: 'ja', text: true, print: true },
    ]);

    expect(parsed.images).toEqual({
      defaultKey,
      finishKeys:        { non_holo: null, reverse_holo: finishKey },
      defaultDimensions: { width: 600, height: 825 },
      finishDimensions:  {
        non_holo:     null,
        reverse_holo: { width: 600, height: 825 },
      },
    });
    expect(parsed.pieces).toEqual([]);
    expect(parsed.links).toEqual([
      {
        platform: 'pokemontcg-io',
        url:      'https://api.pokemontcg.io/v2/cards?q=name%3A%22Test%20Mouse%22',
      },
      {
        platform: 'tcgdex',
        url:      'https://api.tcgdex.net/v2/en/cards?name=Test%20Mouse',
      },
      {
        platform: 'tcgplayer',
        url:      'https://www.tcgplayer.com/search/pokemon/product?q=Test%20Mouse%20001%2F010',
      },
      {
        platform: 'cardmarket',
        url:      'https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=Test%20Mouse%20001%2F010',
      },
    ]);
  });

  test.skipIf(!database)('falls back to Japanese then English when standard text is missing', async () => {
    const result = await readPokemonCardFuzzy(database!, { cardId, locale: 'zhs' });
    expect(result.localization).toMatchObject({ locale: 'ja', name: 'テストねずみ' });
    expect(result.locales).toEqual([
      { locale: 'en', text: true, print: true },
      { locale: 'ja', text: true, print: true },
    ]);

    await database!.$client.unsafe(
      'UPDATE pokemon.card_localizations SET abilities = \'[]\'::jsonb, attacks = \'[]\'::jsonb, effect = \'{}\'::text[] WHERE locale = \'ja\'',
    );
    const textFallback = await readPokemonCardFuzzy(database!, { cardId, locale: 'zhs' });
    expect(textFallback.localization).toMatchObject({ locale: 'en', name: 'Test Mouse' });

    await database!.$client.unsafe('UPDATE pokemon.card_localizations SET deleted_at = now() WHERE locale = \'ja\'');
    const englishFallback = await readPokemonCardFuzzy(database!, { cardId, locale: 'zhs' });
    expect(englishFallback.localization).toMatchObject({ locale: 'en', name: 'Test Mouse' });
  });

  test.skipIf(!database)('selects an explicitly requested set and number and rejects finish input', async () => {
    const result = await readPokemonCardFuzzy(database!, {
      cardId,
      locale: 'en',
      set:    'japanese/test-set',
      number: '001/010',
    });
    expect(result.print.set).toBe('japanese/test-set');
    expect(result.print.lang).toBe('ja');
    expect(result.localization?.locale).toBe('en');

    expect(cardFuzzyInput.safeParse({ cardId, locale: 'en', finish: 'reverse_holo' }).success).toBe(false);
    expect(cardDetailInput.safeParse({ cardId, locale: 'en', finish: 'reverse_holo' }).success).toBe(false);
    expect(printDetailInput.safeParse({
      cardId,
      set:    'english/test-set',
      number: '001/010',
      lang:   'en',
      finish: 'reverse_holo',
    }).success).toBe(false);
  });

  test.skipIf(!database)('returns exact card and full-URL print JSON while rejecting missing records', async () => {
    const cardResult = await readPokemonCardDetail(database!, { cardId, locale: 'en' });
    expect(cardDetail.parse(cardResult).localization.name).toBe('Test Mouse');

    const printResult = await readPokemonPrintDetail(database!, {
      cardId,
      set:    'english/test-set',
      number: '001/010',
      lang:   'en',
    }, { assetBaseUrl });
    const parsed = printDetail.parse(printResult);
    expect(parsed.print.cardId).toBe(cardId);
    expect(parsed.print.finishes).toEqual(['non_holo', 'reverse_holo']);
    expect(parsed.print.counterparts).toEqual([]);
    expect(parsed.images).toEqual({
      default:  `${assetBaseUrl}/pokemon/card/${defaultKey}`,
      finishes: {
        non_holo:     null,
        reverse_holo: `${assetBaseUrl}/pokemon/card/${finishKey}`,
      },
      defaultDimensions: { width: 600, height: 825 },
      finishDimensions:  {
        non_holo:     null,
        reverse_holo: { width: 600, height: 825 },
      },
    });
    expect(parsed.pieces).toEqual([]);

    await expect(readPokemonPrintDetail(database!, {
      cardId,
      set:    'english/test-set',
      number: '999/999',
      lang:   'en',
    }, { assetBaseUrl })).rejects.toBeInstanceOf(PokemonDetailNotFoundError);
    expect(toFullImageResources(assetBaseUrl, {
      defaultKey:        '../escape.avif',
      finishKeys:        {},
      defaultDimensions: { width: 600, height: 825 },
      finishDimensions:  {},
    })).toEqual({
      default:           null,
      finishes:          {},
      defaultDimensions: null,
      finishDimensions:  {},
    });
  });

  test.skipIf(!database)('maps exact query success, invalid parameters to 400 and missing records to 404', async () => {
    const card = await handleCardDetailQuery(database!, { cardId, locale: 'en' });
    expect(card.localization.name).toBe('Test Mouse');

    for (const query of [
      { cardId },
      { cardId, locale: 'invalid' },
      { cardId, locale: 'en', finish: 'reverse_holo' },
    ]) {
      await expect(handleCardDetailQuery(database!, query)).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(handleCardDetailQuery(database!, { cardId: 'missing-card', locale: 'en' }))
      .rejects.toMatchObject({ statusCode: 404 });
    const fallbackCard = await handleCardDetailQuery(database!, { cardId, locale: 'zhs' });
    expect(fallbackCard.localization.locale).toBe('ja');

    const print = await handlePrintDetailQuery(database!, {
      cardId,
      set:    'english/test-set',
      number: '001/010',
      lang:   'en',
    }, assetBaseUrl);
    expect(print.images.default).toBe(`${assetBaseUrl}/pokemon/card/${defaultKey}`);

    for (const query of [
      { cardId, set: 'english/test-set', number: '001/010' },
      { cardId, set: 'english/test-set', number: '001/010', lang: 'invalid' },
      { cardId, set: 'english/test-set', number: '001/010', lang: 'en', finish: 'reverse_holo' },
    ]) {
      await expect(handlePrintDetailQuery(database!, query, assetBaseUrl))
        .rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(handlePrintDetailQuery(database!, {
      cardId,
      set:    'english/test-set',
      number: '999/999',
      lang:   'en',
    }, assetBaseUrl)).rejects.toMatchObject({ statusCode: 404 });
    await expect(handleCardDetailQuery(database!, 'not-an-object'))
      .rejects.toBeInstanceOf(PokemonHttpError);
  });

  test.skipIf(!database)('orders same-date prints and version summaries with language fallback', async () => {
    const db = database!;
    await db.insert(PokemonSet).values([
      {
        setId:       'french/a-set',
        code:        'FA',
        type:        'core',
        name:        'French A',
        printedSize: 100,
        releaseDate: '2025-01-01',
        langs:       ['fr'],
        boosters:    null,
      },
      {
        setId:       'french/b-set',
        code:        'FB',
        type:        'core',
        name:        'French B',
        printedSize: 100,
        releaseDate: '2025-01-01',
        langs:       ['fr'],
        boosters:    null,
      },
    ]);
    await db.insert(SetLocalization).values([
      { setId: 'french/a-set', lang: 'fr', name: 'Ensemble A' },
      { setId: 'french/b-set', lang: 'fr', name: 'Ensemble B' },
    ]);

    const basePrint = {
      cardId,
      lang:           'fr' as const,
      releaseDate:    '2025-01-01',
      rarity:         'Common (C)',
      regulationMark: null,
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        ['Test Artist'],
      illustrationId: 'illus-fr',
      species:        [],
      printedText:    null,
      counterparts:   [],
      finishes:       [],
      image:          null,
      finishImages:   {},
    };
    await db.insert(Print).values([
      { ...basePrint, set: 'french/a-set', number: '002/100' },
      { ...basePrint, set: 'french/a-set', number: '002/100†' },
      { ...basePrint, set: 'french/a-set', number: '010/100' },
      { ...basePrint, set: 'french/a-set', number: '001/100', stamp: 'special' },
      { ...basePrint, set: 'french/a-set', number: '003/100', rarity: 'Uncommon (U)' },
      { ...basePrint, set: 'french/b-set', number: '002/100' },
    ]);

    const result = await readPokemonCardFuzzy(db, { cardId, locale: 'fr' });
    expect(result.print.set).toBe('french/a-set');
    expect(result.print.number).toBe('002/100');
    expect(result.print.lang).toBe('fr');
    expect(result.localization?.locale).toBe('ja');

    expect(result.versions.slice(0, 4).map(version => version.set)).toEqual([
      'french/a-set',
      'french/a-set',
      'french/a-set',
      'french/a-set',
    ]);
    expect(result.versions.slice(0, 5).map(version => version.number)).toEqual([
      '001/100',
      '002/100',
      '002/100†',
      '003/100',
      '010/100',
    ]);
    expect(result.versions.find(version => version.set === 'french/b-set')).toMatchObject({
      setName:        'Ensemble B',
      setCode:        'FB',
      setReleaseDate: '2025-01-01',
      number:         '002/100',
      lang:           'fr',
    });
    expect(result.versions.at(-1)).toMatchObject({
      set:            'japanese/test-set',
      setReleaseDate: '2023-06-01',
    });
    expect(result.locales).toEqual([
      { locale: 'en', text: true, print: true },
      { locale: 'ja', text: true, print: true },
      { locale: 'fr', text: false, print: true },
    ]);
  });

  test.skipIf(!database)('falls back standard text and print language independently without image fallback', async () => {
    const db = database!;
    await db.insert(CardLocalization).values({
      cardId,
      locale:      'zht',
      name:        '測試鼠',
      rubyName:    null,
      evolvesFrom: null,
      abilities:   [],
      attacks:     [],
      effect:      ['繁體效果。'],
      rules:       [],
    });
    await db.insert(PokemonSet).values({
      setId:       'french/only-set',
      code:        'FO',
      type:        'core',
      name:        'French Only',
      printedSize: 100,
      releaseDate: '2025-01-01',
      langs:       ['fr'],
      boosters:    null,
    });
    await db.insert(Print).values({
      cardId,
      set:            'french/only-set',
      number:         '001/100',
      lang:           'fr',
      releaseDate:    '2025-02-01',
      rarity:         'Common',
      regulationMark: null,
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        [],
      illustrationId: null,
      species:        [],
      printedText:    null,
      counterparts:   [],
      finishes:       ['non_holo'],
      image:          null,
      finishImages:   {},
    });

    const printOnly = await readPokemonCardFuzzy(db, { cardId, locale: 'fr' });
    expect(printOnly.print.lang).toBe('fr');
    expect(printOnly.print.set).toBe('french/only-set');
    expect(printOnly.localization?.locale).toBe('ja');
    expect(printOnly.images).toEqual({
      defaultKey:        null,
      finishKeys:        { non_holo: null },
      defaultDimensions: null,
      finishDimensions:  { non_holo: null },
    });
    expect(printOnly.locales).toContainEqual({ locale: 'fr', text: false, print: true });

    const textOnly = await readPokemonCardFuzzy(db, { cardId, locale: 'zht' });
    expect(textOnly.localization).toMatchObject({ locale: 'zht', name: '測試鼠' });
    expect(textOnly.print.lang).toBe('ja');
    expect(textOnly.print.set).toBe('japanese/test-set');
    expect(textOnly.locales).toContainEqual({ locale: 'zht', text: true, print: false });

    await db.$client.unsafe('UPDATE pokemon.prints SET deleted_at = now() WHERE lang = \'ja\'');
    const englishPrintFallback = await readPokemonCardFuzzy(db, { cardId, locale: 'zht' });
    expect(englishPrintFallback.localization).toMatchObject({ locale: 'zht', name: '測試鼠' });
    expect(englishPrintFallback.print.lang).toBe('en');
  });

  test.skipIf(!database)('returns piece positions, numbers and resources in aggregate and full URLs in print JSON', async () => {
    const db = database!;
    const pieceCardId = 'piece-card';
    await db.insert(Card).values({
      cardId:     pieceCardId,
      kind:       'pokemon',
      subtype:    null,
      markers:    [],
      stage:      null,
      level:      null,
      hp:         100,
      types:      ['Water'],
      abilities:  [],
      attacks:    [],
      weakness:   [],
      resistance: [],
      retreat:    null,
    });
    await db.insert(CardLocalization).values([
      {
        cardId:      pieceCardId,
        locale:      'en',
        name:        'Test LEGEND',
        rubyName:    null,
        evolvesFrom: null,
        abilities:   [],
        attacks:     [],
        effect:      ['Whole card standard text.'],
        rules:       [],
      },
      {
        cardId:      pieceCardId,
        locale:      'ja',
        name:        'テスト LEGEND',
        rubyName:    null,
        evolvesFrom: null,
        abilities:   [],
        attacks:     [],
        effect:      ['Whole card Japanese text.'],
        rules:       [],
      },
    ]);
    const basePiecePrint = {
      cardId:         pieceCardId,
      set:            'english/test-set',
      lang:           'en' as const,
      releaseDate:    '2024-01-01',
      rarity:         'LEGEND',
      regulationMark: null,
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        ['Test Artist'],
      illustrationId: 'illus-piece',
      species:        [],
      printedText:    null,
      counterparts:   [],
      finishes:       ['holo'],
      image:          null,
      finishImages:   {},
    };
    await db.insert(Print).values([
      {
        ...basePiecePrint,
        number:        '102/200',
        pieceGroupId:  'piece-group-test',
        pieceFormat:   'legend',
        piecePosition: 2,
      },
      {
        ...basePiecePrint,
        number:        '101/200',
        pieceGroupId:  'piece-group-test',
        pieceFormat:   'legend',
        piecePosition: 1,
      },
      {
        ...basePiecePrint,
        number:   '101/200†',
        material: 'jumbo',
      },
    ]);
    const pieceTargetIds = {
      101:  '00000000-0000-4000-8000-000000000011',
      102:  '00000000-0000-4000-8000-000000000012',
      1011: '00000000-0000-4000-8000-000000000013',
    };
    await db.insert(CardImageTarget).values([
      {
        id:              pieceTargetIds[101],
        sourceSetId:     'english/test-set',
        sourceCardId:    '101',
        sourceVariantId: 'holo',
        slotKind:        'default',
        finish:          null,
        printCardId:     pieceCardId,
        printSet:        'english/test-set',
        printNumber:     '101/200',
        printLang:       'en',
        sourcePictureId: defaultSourcePictureId,
        active:          true,
      },
      {
        id:              pieceTargetIds[102],
        sourceSetId:     'english/test-set',
        sourceCardId:    '102',
        sourceVariantId: 'holo',
        slotKind:        'default',
        finish:          null,
        printCardId:     pieceCardId,
        printSet:        'english/test-set',
        printNumber:     '102/200',
        printLang:       'en',
        sourcePictureId: finishSourcePictureId,
        active:          true,
      },
      {
        id:              pieceTargetIds[1011],
        sourceSetId:     'english/test-set',
        sourceCardId:    '101',
        sourceVariantId: 'jumbo',
        slotKind:        'default',
        finish:          null,
        printCardId:     pieceCardId,
        printSet:        'english/test-set',
        printNumber:     '101/200†',
        printLang:       'en',
        sourcePictureId: defaultSourcePictureId,
        active:          true,
      },
    ]);
    await db.insert(CardImageAssociation).values([
      { targetId: pieceTargetIds[101], manualAssetKey: null, sourcePictureId: defaultSourcePictureId },
      { targetId: pieceTargetIds[102], manualAssetKey: null, sourcePictureId: finishSourcePictureId },
      { targetId: pieceTargetIds[1011], manualAssetKey: null, sourcePictureId: defaultSourcePictureId },
    ]);

    const aggregate = await readPokemonCardFuzzy(db, {
      cardId: pieceCardId,
      locale: 'en',
      set:    'english/test-set',
      number: '101/200',
    });
    const parsed = cardFuzzyResult.parse(aggregate);
    expect(parsed.print.pieceGroupId).toBe('piece-group-test');
    expect(parsed.print.pieceFormat).toBe('legend');
    expect(parsed.print.piecePosition).toBe(1);
    expect(parsed.pieces).toEqual([
      {
        format:   'legend',
        position: 1,
        set:      'english/test-set',
        number:   '101/200',
        lang:     'en',
        images:   {
          defaultKey,
          finishKeys:        { holo: null },
          defaultDimensions: { width: 600, height: 825 },
          finishDimensions:  { holo: null },
        },
      },
      {
        format:   'legend',
        position: 2,
        set:      'english/test-set',
        number:   '102/200',
        lang:     'en',
        images:   {
          defaultKey:        finishKey,
          finishKeys:        { holo: null },
          defaultDimensions: { width: 600, height: 825 },
          finishDimensions:  { holo: null },
        },
      },
    ]);
    expect(parsed.localization?.effect).toEqual(['Whole card standard text.']);

    const exact = await readPokemonPrintDetail(db, {
      cardId: pieceCardId,
      set:    'english/test-set',
      number: '101/200',
      lang:   'en',
    }, { assetBaseUrl });
    const parsedExact = printDetail.parse(exact);
    expect(parsedExact.print.number).toBe('101/200');
    expect(parsedExact.pieces).toEqual([
      {
        format:   'legend',
        position: 1,
        set:      'english/test-set',
        number:   '101/200',
        lang:     'en',
        images:   {
          default:           `${assetBaseUrl}/pokemon/card/${defaultKey}`,
          finishes:          { holo: null },
          defaultDimensions: { width: 600, height: 825 },
          finishDimensions:  { holo: null },
        },
      },
      {
        format:   'legend',
        position: 2,
        set:      'english/test-set',
        number:   '102/200',
        lang:     'en',
        images:   {
          default:           `${assetBaseUrl}/pokemon/card/${finishKey}`,
          finishes:          { holo: null },
          defaultDimensions: { width: 600, height: 825 },
          finishDimensions:  { holo: null },
        },
      },
    ]);

    const jumbo = await readPokemonCardFuzzy(db, {
      cardId: pieceCardId,
      locale: 'en',
      set:    'english/test-set',
      number: '101/200†',
    });
    expect(jumbo.print.material).toBe('jumbo');
    expect(jumbo.pieces).toEqual([]);
    const exactJumbo = await readPokemonPrintDetail(db, {
      cardId: pieceCardId,
      set:    'english/test-set',
      number: '101/200†',
      lang:   'en',
    }, { assetBaseUrl });
    expect(exactJumbo.pieces).toEqual([]);
  });

  test.skipIf(!database)('reloads exact set, number and same-number dagger links', async () => {
    const db = database!;
    await db.insert(Print).values({
      cardId,
      set:            'japanese/test-set',
      number:         '001/010†',
      lang:           'ja',
      releaseDate:    '2023-06-01',
      rarity:         'Promo',
      regulationMark: null,
      stamp:          null,
      edition:        null,
      editionMark:    null,
      material:       null,
      errorState:     null,
      serialCode:     null,
      printRun:       null,
      eReaderStrip:   null,
      artists:        ['Test Artist'],
      illustrationId: 'illus-1',
      species:        [],
      printedText:    null,
      counterparts:   [],
      finishes:       [],
      image:          null,
      finishImages:   {},
    });

    const plain = await readPokemonCardFuzzy(db, {
      cardId,
      locale: 'en',
      set:    'japanese/test-set',
      number: '001/010',
    });
    expect(plain.print.number).toBe('001/010');
    expect(plain.print.lang).toBe('ja');
    expect(plain.localization?.locale).toBe('en');

    const dagger = await readPokemonCardFuzzy(db, {
      cardId,
      locale: 'en',
      set:    'japanese/test-set',
      number: '001/010†',
    });
    expect(dagger.print.number).toBe('001/010†');
    expect(dagger.print.rarity).toBe('Promo');
    expect(dagger.print.lang).toBe('ja');
    expect(dagger.localization?.locale).toBe('en');
    expect(dagger.versions.some(version => version.number === '001/010†')).toBe(true);
  });
});
