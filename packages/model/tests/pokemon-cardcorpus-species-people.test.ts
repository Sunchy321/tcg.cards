import { describe, expect, test } from 'bun:test';

import { artist, artists } from '../src/pokemon/schema/data/cardcorpus/artist';
import { character, characters } from '../src/pokemon/schema/data/cardcorpus/character';
import { family, pokemon, pokemonCards } from '../src/pokemon/schema/data/cardcorpus/species';

/** Minimal card summary used inside artist, character and species card lists. */
function cardSummaryFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:          'card',
    set:            'english/base-set',
    id:             '007',
    name:           'Squirtle',
    englishName:    'Squirtle',
    language:       'en',
    released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00007' },
    defaultVariant: 'plain',
    extraCard:      'kept',
    ...overrides,
  };
}

/** Minimal valid pokemon.json fixture with numeric dex identifiers and form ids. */
function pokemonFixture(overrides: Record<string, unknown> = {}) {
  return {
    speciesCount:    1,
    formCount:       2,
    familyCount:     1,
    transitionCount: 1,
    generations:     [{ generation: 1, region: 'Kanto' }],
    regions:         { alola: { label: 'Alola', term: 'alolan', extraRegion: 'kept' } },
    species:         [{
      dex:        52,
      name:       'Meowth',
      generation: 1,
      category:   'Scratch Cat Pokémon',
      status:     'baby',
      family:     { $kind: 'pokemon-family', id: 'meowth', extraPointer: 'kept' },
      names:      { en: 'Meowth', ja: 'ニャース' },
      types:      ['normal'],
      tagline:    'A curious cat.',
      forms:      [
        { id: '52', name: 'Meowth', generation: 1, cardCount: 20, extraForm: 'kept' },
        { id: '52:galar', name: 'Galarian Meowth', category: 'regional', generation: 8, cardCount: 4 },
      ],
      cardCount:      20,
      catalogs:       ['english', 'japanese'],
      totalCardCount: 24,
      pictures:       { artwork: 'a'.repeat(32) },
      extraSpecies:   'kept',
    }],
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal valid evolution family fixture with form transitions and evolution targets. */
function familyFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:      'meowth',
    species: [{
      dex:         52,
      name:        'Meowth',
      generation:  1,
      category:    'Scratch Cat Pokémon',
      status:      'baby',
      family:      { $kind: 'pokemon-family', id: 'meowth' },
      names:       { en: 'Meowth' },
      description: { fun: 'Playful.', guide: 'A cat.', tagline: 'Cat.' },
      branches:    { text: 'Branches here.' },
      forms:       [{
        id:          '52',
        name:        'Meowth',
        generation:  1,
        types:       ['normal'],
        battleOnly:  true,
        names:       { en: 'Meowth' },
        pictures:    { artwork: 'a'.repeat(32) },
        description: { fun: 'Fun.' },
        evolvesInto: [{ $kind: 'form', species: 53, id: '53', extraTarget: 'kept' }],
        extraForm:   'kept',
      }, {
        id:         '52:galar',
        name:       'Galarian Meowth',
        category:   'regional',
        region:     'galar',
        generation: 8,
        types:      ['steel'],
      }],
      extraSpecies: 'kept',
    }],
    transitions: [{
      from:            { $kind: 'form', species: 52, id: '52' },
      to:              { $kind: 'form', species: 53, id: '53' },
      change:          'evolves',
      with:            'Some species',
      how:             'At level 28.',
      otherWays:       ['Trade.'],
      note:            { text: 'Note.', term: 'regional_evolution' },
      extraTransition: 'kept',
    }],
    extraRoot: 'kept',
    ...overrides,
  };
}

describe('CardCorpus species and family models', () => {
  test('parses numeric species identifiers, form identifiers and evolution relationships with unknown fields preserved', () => {
    const parsedPokemon = pokemon.parse(pokemonFixture());
    expect(parsedPokemon.extraRoot).toBe('kept');
    expect(parsedPokemon.regions.alola?.extraRegion).toBe('kept');
    const species = parsedPokemon.species[0]!;
    expect(species.dex).toBe(52);
    expect(species.forms.map(form => form.id)).toEqual(['52', '52:galar']);
    expect(species.forms[1]?.category).toBe('regional');
    expect(species.extraSpecies).toBe('kept');
    expect(species.family).toEqual(expect.objectContaining({ id: 'meowth', extraPointer: 'kept' }));

    const parsedFamily = family.parse(familyFixture());
    expect(parsedFamily.extraRoot).toBe('kept');
    expect(parsedFamily.species[0]?.extraSpecies).toBe('kept');
    expect(parsedFamily.species[0]?.forms[0]?.id).toBe('52');
    expect(parsedFamily.species[0]?.forms[0]?.evolvesInto?.[0]).toMatchObject({
      $kind:       'form',
      species:     53,
      id:          '53',
      extraTarget: 'kept',
    });
    expect(parsedFamily.species[0]?.forms[1]?.region).toBe('galar');
    expect(parsedFamily.transitions[0]).toMatchObject({
      change:          'evolves',
      note:            { text: 'Note.', term: 'regional_evolution' },
      extraTransition: 'kept',
    });

    const cards = pokemonCards.parse({
      dex:     52,
      name:    'Meowth',
      catalog: 'english',
      cards:   [cardSummaryFixture()],
      forms:   [{
        form:  { $kind: 'form', species: 52, id: '52:galar', name: 'Galarian Meowth' },
        cards: [cardSummaryFixture({ id: '012', extraFormCard: 'kept' })],
      }],
      extraRoot: 'kept',
    });
    expect(cards.dex).toBe(52);
    expect(cards.cards?.[0]?.extraCard).toBe('kept');
    expect(cards.forms?.[0]?.form.id).toBe('52:galar');
    expect(cards.forms?.[0]?.cards[0]?.id).toBe('012');
  });

  test('rejects invalid species, form and transition values', () => {
    expect(pokemon.safeParse(pokemonFixture({
      species: [{ ...pokemonFixture().species[0], dex: 0 }],
    })).success).toBe(false);
    expect(pokemon.safeParse(pokemonFixture({
      species: [{
        ...pokemonFixture().species[0],
        forms: [{ id: '52', name: 'Meowth', generation: 1, category: 'unknown' }],
      }],
    })).success).toBe(false);
    expect(pokemon.safeParse(pokemonFixture({
      species: [{ ...pokemonFixture().species[0], status: 'mega' }],
    })).success).toBe(false);
    expect(pokemon.safeParse(pokemonFixture({
      species: [{ ...pokemonFixture().species[0], catalogs: ['unknown'] }],
    })).success).toBe(false);
    expect(family.safeParse(familyFixture({
      transitions: [{
        from:   { $kind: 'form', species: 52, id: '52' },
        to:     { $kind: 'form', species: 53, id: '53' },
        change: 'unknown',
      }],
    })).success).toBe(false);
    expect(family.safeParse(familyFixture({
      species: [{
        ...familyFixture().species[0],
        forms: [{ id: '52', name: 'Meowth', generation: 1, types: [], description: {} }],
      }],
    })).success).toBe(false);
  });
});

describe('CardCorpus artist and character models', () => {
  test('parses independent profiles and per-catalog card summary lists with unknown fields preserved', () => {
    const parsedArtists = artists.parse({
      artistCount: 1,
      artists:     [{
        id:          'ken-sugimori',
        name:        'Ken Sugimori',
        cardCount:   2,
        catalogs:    ['english', 'japanese'],
        credits:     ['K. Sugimori'],
        extraArtist: 'kept',
      }],
      extraRoot: 'kept',
    });
    expect(parsedArtists.extraRoot).toBe('kept');
    expect(parsedArtists.artists[0]).toMatchObject({
      id:          'ken-sugimori',
      credits:     ['K. Sugimori'],
      extraArtist: 'kept',
    });

    const parsedArtist = artist.parse({
      id:        'ken-sugimori',
      name:      'Ken Sugimori',
      catalog:   'english',
      cards:     [cardSummaryFixture()],
      extraRoot: 'kept',
    });
    expect(parsedArtist.catalog).toBe('english');
    expect(parsedArtist.cards[0]?.extraCard).toBe('kept');

    const parsedCharacters = characters.parse({
      characterCount: 1,
      characters:     [{
        id:             'misty',
        name:           'Misty',
        cardCount:      5,
        catalogs:       ['english'],
        extraCharacter: 'kept',
      }],
      extraRoot: 'kept',
    });
    expect(parsedCharacters.characters[0]).toMatchObject({
      id:             'misty',
      extraCharacter: 'kept',
    });

    const parsedCharacter = character.parse({
      id:      'misty',
      name:    'Misty',
      catalog: 'english',
      cards:   [cardSummaryFixture({
        id:                 '098',
        roles:              ['subject', 'owner'],
        extraCharacterCard: 'kept',
      })],
      extraRoot: 'kept',
    });
    expect(parsedCharacter.cards[0]?.roles).toEqual(['subject', 'owner']);
    expect(parsedCharacter.cards[0]?.extraCharacterCard).toBe('kept');
  });

  test('rejects invalid catalog and character role values', () => {
    expect(artists.safeParse({
      artistCount: 1,
      artists:     [{ id: 'a', name: 'A', cardCount: 0, catalogs: ['unknown'] }],
    }).success).toBe(false);
    expect(artist.safeParse({
      id:      'a',
      name:    'A',
      catalog: 'unknown',
      cards:   [],
    }).success).toBe(false);
    expect(character.safeParse({
      id:      'misty',
      name:    'Misty',
      catalog: 'english',
      cards:   [cardSummaryFixture({ roles: [] })],
    }).success).toBe(false);
    expect(character.safeParse({
      id:      'misty',
      name:    'Misty',
      catalog: 'english',
      cards:   [cardSummaryFixture({ roles: ['subject', 'subject'] })],
    }).success).toBe(false);
    expect(character.safeParse({
      id:      'misty',
      name:    'Misty',
      catalog: 'english',
      cards:   [cardSummaryFixture({ roles: ['other'] })],
    }).success).toBe(false);
  });
});
