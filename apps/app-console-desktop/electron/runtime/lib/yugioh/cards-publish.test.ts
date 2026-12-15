import { expect, test } from 'bun:test';

import type { Ambit } from '@tcg-cards/model/ambit';

import { buildCardPublishPlan, buildRemoteCardValues, hashCardRow, type PublishCardRow } from './cards-publish';

/** Builds a complete card bundle so hashing covers every published field. */
function makeCard(
  legalities: string | Record<string, string>,
  categories: { typeMain?: string[], typeSub?: string[] } = {},
  ambit: Ambit = 'full',
): PublishCardRow {
  return {
    card: {
      id:                      '1',
      cid:                     null,
      password:                null,
      ambit,
      ot:                      null,
      setcode:                 null,
      typeMain:                categories.typeMain ?? [],
      typeSub:                 categories.typeSub ?? [],
      attack:                  null,
      defense:                 null,
      level:                   null,
      race:                    null,
      attribute:               null,
      legalities,
      primaryImageR2Bucket:    null,
      primaryImageR2Key:       null,
      primaryImageContentType: null,
      primaryImageByteSize:    null,
      primaryImageWidth:       null,
      primaryImageHeight:      null,
      primaryImageSha256:      null,
      primaryImageDeletedAt:   null,
      createdAt:               new Date(0),
      updatedAt:               new Date(0),
      deletedAt:               null,
    },
    localizations: [],
    nameVariants:  [],
  };
}

test('includes legalities in the card publish hash and remote values', () => {
  const legal = makeCard({ goat: 'legal', ocg: 'limited' });
  const banned = makeCard({ goat: 'legal', ocg: 'banned' });

  expect(hashCardRow(legal)).not.toBe(hashCardRow(banned));
  expect(buildRemoteCardValues(legal).legalities).toEqual({ goat: 'legal', ocg: 'limited' });
});

test('marks a card as updated when only its legalities change', () => {
  const initial = makeCard({ goat: 'legal', ocg: 'legal' });
  const changed = makeCard({ goat: 'legal', ocg: 'banned' });
  const plan = buildCardPublishPlan([changed], new Map([[initial.card.id, hashCardRow(initial)]]));

  expect(plan.counts).toEqual({
    totalRowCount:     1,
    changedRowCount:   1,
    insertedRowCount:  0,
    updatedRowCount:   1,
    unchangedRowCount: 0,
  });
  expect(plan.rows[0]?.action).toBe('update');
});

test('includes card ambit in the card publish hash and remote values', () => {
  const primary = makeCard({}, {}, 'primary');
  const additional = makeCard({}, {}, 'additional');
  const plan = buildCardPublishPlan([primary], new Map([[primary.card.id, hashCardRow(additional)]]));

  expect(hashCardRow(primary)).not.toBe(hashCardRow(additional));
  expect(buildRemoteCardValues(primary).ambit).toBe('primary');
  expect(plan.rows[0]?.action).toBe('update');
});

test('includes card categories in the card publish hash and remote values', () => {
  const effect = makeCard({}, { typeMain: ['monster'], typeSub: ['effect'] });
  const pendulum = makeCard({}, { typeMain: ['monster'], typeSub: ['effect', 'pendulum'] });

  expect(hashCardRow(effect)).not.toBe(hashCardRow(pendulum));
  expect(buildRemoteCardValues(effect)).toMatchObject({
    typeMain: ['monster'],
    typeSub:  ['effect'],
  });
});
