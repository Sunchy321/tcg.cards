import { expect, test } from 'bun:test';

import {
  mercenaryCardDbfIds,
  parseAbilityTiers,
  parseEquipmentTiers,
  parseMercenaryAbilityLinks,
  parseMercenaryArtVariations,
  parseMercenaryEquipmentLinks,
  parseMercenaryRecords,
  parseMercenarySpecializations,
} from './hearthstone-mercenaries';

test('separates the mercenary, its skins and its skills and equipment', () => {
  const roles = mercenaryCardDbfIds(
    parseMercenaryRecords({ Records: [
      { m_ID: 1, m_collectible: 1 },
      { m_ID: 2, m_collectible: 0 },
    ] }),
    parseMercenaryArtVariations({ Records: [
      { m_lettuceMercenaryId: 1, m_cardId: 100, m_defaultVariation: 1 },
      { m_lettuceMercenaryId: 1, m_cardId: 101, m_defaultVariation: 0 },
      { m_lettuceMercenaryId: 2, m_cardId: 200, m_defaultVariation: 1 },
      { m_lettuceMercenaryId: 2, m_cardId: 201, m_defaultVariation: 0 },
    ] }),
    parseMercenarySpecializations({ Records: [
      { m_ID: 10, m_lettuceMercenaryId: 1 },
      { m_ID: 20, m_lettuceMercenaryId: 2 },
    ] }),
    parseMercenaryAbilityLinks({ Records: [
      { m_lettuceMercenarySpecializationId: 10, m_lettuceAbilityId: 1000 },
      { m_lettuceMercenarySpecializationId: 20, m_lettuceAbilityId: 2000 },
    ] }),
    parseAbilityTiers({ Records: [
      { m_lettuceAbilityId: 1000, m_cardId: 1001 },
      { m_lettuceAbilityId: 1000, m_cardId: 1002 },
      { m_lettuceAbilityId: 2000, m_cardId: 2001 },
    ] }),
    parseMercenaryEquipmentLinks({ Records: [
      { m_lettuceMercenaryId: 1, m_lettuceEquipmentId: 3000 },
      { m_lettuceMercenaryId: 2, m_lettuceEquipmentId: 4000 },
    ] }),
    parseEquipmentTiers({ Records: [
      { m_lettuceEquipmentId: 3000, m_cardId: 3001 },
      { m_lettuceEquipmentId: 4000, m_cardId: 4001 },
    ] }),
  );

  expect([...roles.collectible]).toEqual([100]);
  expect([...roles.skins]).toEqual([101]);
  expect([...roles.skillOrEquipment].sort((left, right) => left - right)).toEqual([1001, 1002, 3001]);
});

test('ignores malformed records instead of failing', () => {
  expect(parseMercenaryRecords({ Records: [{ m_ID: 'x' }, {}, null] })).toEqual([]);
  expect(parseMercenaryArtVariations(null)).toEqual([]);
  expect(parseMercenaryAbilityLinks(null)).toEqual([]);
  expect(parseMercenarySpecializations(null)).toEqual([]);
  expect(parseMercenaryEquipmentLinks(null)).toEqual([]);
  expect(parseAbilityTiers(null)).toEqual([]);
  expect(parseEquipmentTiers(null)).toEqual([]);
});
