import { describe, expect, test } from 'bun:test';

import type { SpeciesDetail } from '@tcg-cards/model/pokemon/detail';
import type { PrintedText } from '@tcg-cards/model/pokemon/schema/print';

import {
  buildCardTextView,
  buildPokedexEntries,
  hasPrintedText,
  type CardTextSource,
} from '../app/utils/card-text';

/** Builds a complete printed text block for value, order and wording comparisons. */
function printedText(overrides: Partial<PrintedText> = {}): PrintedText {
  return {
    kind:      'pokemon',
    subtype:   'ex',
    markers:   ['Tera'],
    stage:     'Stage 1',
    level:     12,
    hp:        130,
    types:     ['Fire'],
    abilities: [{
      label: 'Printed Ability Label',
      name:  'Printed Ability',
      text:  'Printed {Fire} ability text.',
    }],
    attacks: [{
      label:  'GX',
      cost:   ['Fire'],
      damage: '130+',
      name:   'Printed First',
      text:   'Printed attack text.',
    }, {
      label:  null,
      cost:   [],
      damage: '10',
      name:   'Printed Second',
      text:   null,
    }],
    weakness:    [{ type: 'Water', value: '×2' }],
    resistance:  [{ type: 'Fighting', value: '-30' }],
    retreat:     2,
    name:        'Printed Mouse',
    rubyName:    null,
    evolvesFrom: 'Old Mouse',
    effect:      ['Printed effect.'],
    rules:       [{ label: 'Printed Rule', text: 'Printed rule text.' }],
    flavor:      'Printed flavor text.',
    ...overrides,
  };
}

/** Builds one aggregate detail source with distinct standard and printed values. */
function sampleSource(): CardTextSource {
  return {
    card: {
      cardId:    'mouse--1234',
      kind:      'pokemon',
      subtype:   null,
      markers:   ['TAG TEAM'],
      stage:     'Basic',
      level:     null,
      hp:        60,
      types:     ['Lightning'],
      abilities: [{ label: 'Ability' }],
      attacks:   [
        { label: null, cost: ['Lightning'], damage: '20' },
        { label: null, cost: ['Water', 'Colorless'], damage: '30×' },
      ],
      weakness:   [{ type: 'Fighting', value: '×2' }],
      resistance: [],
      retreat:    0,
    },
    localization: {
      locale:      'en',
      name:        'Standard Mouse',
      evolvesFrom: null,
      abilities:   [{ name: 'Standard Ability', text: 'Standard {Water} ability.' }],
      attacks:     [
        { name: 'Standard First', text: 'Standard attack text.' },
        { name: 'Standard Second', text: null },
      ],
      effect: [],
      rules:  [{ label: 'Rule', text: 'Standard rule text.' }],
    },
    print: {
      lang:        'ja',
      printedText: printedText(),
    },
  };
}

describe('Pokémon card text view', () => {
  test('standard mode uses standard values and localization while keeping printed flavor', () => {
    const view = buildCardTextView(sampleSource(), 'standard');

    expect(view).toEqual({
      mode:        'standard',
      name:        'Standard Mouse',
      lang:        'en',
      kind:        'pokemon',
      subtype:     null,
      markers:     ['TAG TEAM'],
      stage:       'Basic',
      level:       null,
      hp:          60,
      types:       ['Lightning'],
      evolvesFrom: null,
      abilities:   [{ label: 'Ability', name: 'Standard Ability', text: 'Standard {Water} ability.' }],
      attacks:     [
        { label: null, name: 'Standard First', text: 'Standard attack text.', cost: ['Lightning'], damage: '20' },
        { label: null, name: 'Standard Second', text: null, cost: ['Water', 'Colorless'], damage: '30×' },
      ],
      effect:     [],
      rules:      [{ label: 'Rule', text: 'Standard rule text.' }],
      weakness:   [{ type: 'Fighting', value: '×2' }],
      resistance: [],
      retreat:    0,
      flavor:     'Printed flavor text.',
    });
  });

  test('printed mode switches wording, values, language and attack order together', () => {
    const view = buildCardTextView(sampleSource(), 'printed');

    expect(view).toEqual({
      mode:        'printed',
      name:        'Printed Mouse',
      lang:        'ja',
      kind:        'pokemon',
      subtype:     'ex',
      markers:     ['Tera'],
      stage:       'Stage 1',
      level:       12,
      hp:          130,
      types:       ['Fire'],
      evolvesFrom: 'Old Mouse',
      abilities:   [{
        label: 'Printed Ability Label',
        name:  'Printed Ability',
        text:  'Printed {Fire} ability text.',
      }],
      attacks: [
        { label: 'GX', name: 'Printed First', text: 'Printed attack text.', cost: ['Fire'], damage: '130+' },
        { label: null, name: 'Printed Second', text: null, cost: [], damage: '10' },
      ],
      effect:     ['Printed effect.'],
      rules:      [{ label: 'Printed Rule', text: 'Printed rule text.' }],
      weakness:   [{ type: 'Water', value: '×2' }],
      resistance: [{ type: 'Fighting', value: '-30' }],
      retreat:    2,
      flavor:     'Printed flavor text.',
    });
  });

  test('keeps the printed option available when both texts are identical and disables only null printed text', () => {
    const source = sampleSource();
    source.print.printedText = printedText({
      kind:      'pokemon',
      subtype:   null,
      markers:   ['TAG TEAM'],
      stage:     'Basic',
      level:     null,
      hp:        60,
      types:     ['Lightning'],
      abilities: [{ label: 'Ability', name: 'Standard Ability', text: 'Standard {Water} ability.' }],
      attacks:   [
        { label: null, cost: ['Lightning'], damage: '20', name: 'Standard First', text: 'Standard attack text.' },
        { label: null, cost: ['Water', 'Colorless'], damage: '30×', name: 'Standard Second', text: null },
      ],
      weakness:    [{ type: 'Fighting', value: '×2' }],
      resistance:  [],
      retreat:     0,
      name:        'Standard Mouse',
      evolvesFrom: null,
      effect:      [],
      rules:       [{ label: 'Rule', text: 'Standard rule text.' }],
      flavor:      null,
    });

    expect(hasPrintedText(source)).toBe(true);
    const standard = buildCardTextView(source, 'standard');
    const printed = buildCardTextView(source, 'printed');
    expect({ ...standard, mode: 'printed' as const, lang: 'ja' as const }).toEqual(printed);

    source.print.printedText = null;
    expect(hasPrintedText(source)).toBe(false);
    expect(buildCardTextView(source, 'printed').mode).toBe('standard');
  });

  test('keeps empty printed fields without falling back when printed text exists', () => {
    const source = sampleSource();
    source.print.printedText = printedText({
      name:       'Abra',
      hp:         null,
      types:      [],
      abilities:  [],
      attacks:    [],
      effect:     [],
      rules:      [],
      weakness:   [],
      resistance: [],
      retreat:    null,
      level:      null,
      stage:      null,
      subtype:    null,
      markers:    [],
      flavor:     null,
    });

    expect(hasPrintedText(source)).toBe(true);
    const view = buildCardTextView(source, 'printed');
    expect(view.attacks).toEqual([]);
    expect(view.abilities).toEqual([]);
    expect(view.hp).toBeNull();
    expect(view.retreat).toBeNull();
    expect(view.name).toBe('Abra');
  });

  test('keeps irregular trainer fields while distinguishing Pokémon retreat data', () => {
    const source: CardTextSource = {
      card: {
        cardId:     'old-amber',
        kind:       'trainer',
        subtype:    'Item',
        markers:    [],
        stage:      null,
        level:      null,
        hp:         50,
        types:      [],
        abilities:  [],
        attacks:    [{ label: null, cost: [], damage: '20' }],
        weakness:   [],
        resistance: [],
        retreat:    0,
      },
      localization: {
        locale:      'en',
        name:        'Old Amber',
        evolvesFrom: null,
        abilities:   [],
        attacks:     [{ name: 'Rock', text: 'Attack text.' }],
        effect:      ['Effect text.'],
        rules:       [],
      },
      print: { lang: 'en', printedText: null },
    };
    const view = buildCardTextView(source, 'standard');
    expect(view.kind).toBe('trainer');
    expect(view.hp).toBe(50);
    expect(view.attacks).toHaveLength(1);
    expect(view.attacks[0]).toMatchObject({ name: 'Rock', cost: [], damage: '20' });
    expect(view.effect).toEqual(['Effect text.']);
    expect(view.retreat).toBeNull();

    source.card.kind = 'pokemon';
    source.card.retreat = 0;
    expect(buildCardTextView(source, 'standard').retreat).toBe(0);

    source.card.retreat = null;
    expect(buildCardTextView(source, 'standard').retreat).toBeNull();
  });

  test('drops no-cost markers from attack costs while keeping plus extra-cost tokens', () => {
    const source = sampleSource();
    source.print.printedText = printedText({
      attacks: [{
        label:  'GX',
        cost:   ['Fire', '[plus]', '[free]', 'FREE', '0'],
        damage: '180',
        name:   'Extra Cost Attack',
        text:   'Attack text.',
      }],
    });

    const view = buildCardTextView(source, 'printed');
    expect(view.attacks).toHaveLength(1);
    expect(view.attacks[0]?.cost).toEqual(['Fire', '[plus]']);
  });

  test('builds localized Pokédex entries with referenced forms', () => {
    const species: SpeciesDetail[] = [{
      dex:        3,
      name:       'Venusaur',
      generation: 1,
      category:   'Seed Pokémon',
      family:     'bulbasaur',
      types:      ['grass', 'poison'],
      forms:      [
        { id: '3', name: 'Venusaur', category: null, generation: 1 },
        { id: '3:mega', name: 'Mega Venusaur', category: 'mega', generation: 6 },
      ],
      localization: [
        { dex: 3, locale: 'en', name: 'Venusaur' },
        { dex: 3, locale: 'ja', name: 'フシギバナ' },
      ],
    }, {
      dex:          6,
      name:         'Charizard',
      generation:   1,
      category:     'Flame Pokémon',
      family:       'charmander',
      types:        ['fire'],
      forms:        [],
      localization: [],
    }];

    expect(buildPokedexEntries(
      species,
      [{ id: 3, forms: ['3:mega'] }, { id: 6, forms: [] }],
      ['zhs', 'ja', 'en'],
    )).toEqual([
      { dex: 3, name: 'フシギバナ', category: 'Seed Pokémon', formNames: ['Mega Venusaur'] },
      { dex: 6, name: 'Charizard', category: 'Flame Pokémon', formNames: [] },
    ]);
  });
});
