import { expect, test } from 'bun:test';

import { announcementRuleId, type Config } from '@tcg-cards/model/legality/config';
import type { Facts } from '@tcg-cards/model/legality/condition';
import { computeCardWithRuleTrace } from '@tcg-cards/shared/legality/compute';
import { computeLegalityBatch, type BatchCard } from './bulk';
import { calculateHearthstoneDerivation } from './hearthstone-derivation';

test('uses the same reachable cards in preview and batch, respecting restrictions and patch presence', () => {
  const formats = ['battlegrounds', 'classic'];
  const config: Config = {
    formats,
    overallRules: [{
      id:      '00000000-0000-4000-8000-000000000009',
      slug:    'overall-legal',
      cardIds: ['new'],
      status:  'legal',
      payload: {},
    }],
    rules: [
      { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
      {
        id:      '00000000-0000-4000-8000-000000000010',
        slug:    'pool',
        formats: [],
        cardIds: ['origin'],
        status:  'legal',
        payload: {},
      },
      {
        id:      '00000000-0000-4000-8000-000000000011',
        slug:    'derived',
        formats: [],
        cardIds: [],
        status:  'derived',
        payload: { condition: { kind: 'derivable' } },
      },
    ],
  };
  const ids = ['origin', 'removed', 'banned', 'deck-ban', 'other-deck-ban', 'random-ban', 'bridge', 'end', 'isolated', 'new', 'historic', 'only-current', 'collectible'];
  const formatFacts = {
    formatBanlist: {
      battlegrounds: {
        'removed':        'unavailable',
        'banned':         'banned',
        'deck-ban':       'banned_in_deck',
        'other-deck-ban': 'banned_in_deck',
        'random-ban':     'banned_in_card_pool',
      },
    },
  };
  const byCard = new Map(ids.map(id => {
    const facts: Facts = {
      ...formatFacts,
      card:   { id, collectible: id === 'collectible' },
      prints: [],
    };
    const classic: Facts = { ...facts, formatCardExists: { classic: id !== 'new' && id !== 'only-current' } };
    return [id, { facts, byFormat: { classic } }];
  }));
  const relations = [
    ['origin', 'removed', 'battlegrounds'],
    ['removed', 'deck-ban', 'battlegrounds'],
    ['deck-ban', 'random-ban', 'battlegrounds'],
    ['random-ban', 'bridge', 'battlegrounds'],
    ['origin', 'banned', 'battlegrounds'],
    ['banned', 'end', 'battlegrounds'],
    ['bridge', 'end', 'battlegrounds'],
    ['end', 'bridge', 'battlegrounds'],
    ['other-deck-ban', 'isolated', 'battlegrounds'],
    ['new', 'historic', null],
    ['origin', 'only-current', null],
    ['origin', 'collectible', null],
    ['origin', 'missing', null],
  ].map(([sourceCardId, targetCardId, formatId]) => ({
    sourceCardId: sourceCardId!,
    targetCardId: targetCardId!,
    formatId:     formatId ?? null,
  }));

  const derivation = calculateHearthstoneDerivation(config, formats, relations, byCard);
  expect(derivation.missingRelations).toEqual([{
    sourceCardId: 'origin', targetCardId: 'missing', formatId: null, missingSource: false, missingTarget: true,
  }]);
  const cards: BatchCard[] = ids.map(cardId => ({
    cardId,
    name:                cardId,
    version:             '',
    legalities:          {},
    facts:               byCard.get(cardId)!.facts.card,
    formatFactsByFormat: byCard.get(cardId)!.byFormat,
    prints:              [],
  }));
  const batch = computeLegalityBatch({ game: 'hearthstone', config, availableFormats: formats, formatNames: {}, formatFacts, cards, derivation: derivation.byFormat });
  const outcomes = Object.fromEntries(cards.map(card => {
    const input = byCard.get(card.cardId)!;
    const preview = computeCardWithRuleTrace('hearthstone', card.cardId, config, formats, input.facts,
      format => input.byFormat[format as 'classic'] ?? input.facts, { derivation: derivation.byFormat });
    expect(batch.cardChanges.find(row => row.cardId === card.cardId)?.legalities).toEqual(preview.legalities);
    return [card.cardId, preview.legalities];
  }));
  expect(outcomes.removed).toEqual({ battlegrounds: 'derived', classic: 'unavailable' });
  expect(outcomes.banned).toEqual({ battlegrounds: 'banned', classic: 'unavailable' });
  expect(outcomes['deck-ban']).toEqual({ battlegrounds: 'banned_in_deck', classic: 'unavailable' });
  expect(outcomes['random-ban']).toEqual({ battlegrounds: 'banned_in_card_pool', classic: 'unavailable' });
  expect(outcomes.end).toEqual({ battlegrounds: 'derived', classic: 'unavailable' });
  expect(outcomes.isolated).toEqual({ battlegrounds: 'unavailable', classic: 'unavailable' });
  expect(outcomes.new).toBe('legal');
  expect(outcomes.historic).toEqual({ battlegrounds: 'derived', classic: 'unavailable' });
  expect(outcomes['only-current']).toEqual({ battlegrounds: 'derived', classic: 'unavailable' });
  expect(outcomes.collectible).toEqual({ battlegrounds: 'unavailable', classic: 'unavailable' });

  const blocked = calculateHearthstoneDerivation(config, formats, relations.filter(edge => edge.sourceCardId !== 'bridge'), byCard);
  expect(blocked.byFormat.get('battlegrounds')?.has('end')).toBe(false);
});

test('uses the dependency format result and leaves saved relations intact when a mechanic is disabled', () => {
  const formats = ['wild', 'battlegrounds'];
  const config: Config = {
    formats,
    overallRules: [{
      id:      '00000000-0000-4000-8000-000000000020',
      slug:    'cosmetic',
      cardIds: ['skin'],
      status:  'cosmetic',
      payload: {},
    }],
    rules: [
      {
        id:      '00000000-0000-4000-8000-000000000021',
        slug:    'mechanic',
        formats: ['battlegrounds'],
        cardIds: ['origin'],
        status:  'minor',
        payload: { condition: { kind: 'mechanicEnabled', mechanic: 'trinket' } },
      },
      {
        id:      '00000000-0000-4000-8000-000000000022',
        slug:    'wild-source',
        formats: ['wild'],
        cardIds: ['bridge'],
        status:  'legal',
        payload: { condition: { kind: 'formatStatus', format: 'battlegrounds', status: 'derived' } },
      },
      {
        id:      '00000000-0000-4000-8000-000000000023',
        slug:    'derived',
        formats: [],
        cardIds: [],
        status:  'derived',
        payload: { condition: { kind: 'derivable' } },
      },
    ],
  };
  const relations = [
    { sourceCardId: 'origin', targetCardId: 'bridge', formatId: 'battlegrounds' },
    { sourceCardId: 'bridge', targetCardId: 'child', formatId: 'wild' },
    { sourceCardId: 'origin', targetCardId: 'skin', formatId: null },
    { sourceCardId: 'skin', targetCardId: 'cosmetic-child', formatId: null },
  ];
  const originalRelations = structuredClone(relations);
  const cards = new Map(['origin', 'bridge', 'child', 'skin', 'cosmetic-child'].map(id => [id, {
    facts:    { card: { id }, prints: [], enabledMechanics: new Set(['trinket']) },
    byFormat: {},
  }]));

  const enabled = calculateHearthstoneDerivation(config, formats, relations, cards);
  expect([...enabled.byFormat.get('battlegrounds')!]).toEqual(['bridge']);
  expect([...enabled.byFormat.get('wild')!]).toEqual(['child']);

  for (const card of cards.values()) {
    card.facts.enabledMechanics.clear();
  }
  const disabled = calculateHearthstoneDerivation(config, formats, relations, cards);
  expect([...disabled.byFormat.get('battlegrounds')!]).toEqual([]);
  expect([...disabled.byFormat.get('wild')!]).toEqual([]);
  expect(relations).toEqual(originalRelations);
});
