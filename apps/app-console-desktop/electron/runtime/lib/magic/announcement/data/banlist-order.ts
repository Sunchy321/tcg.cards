/** Display sort order of banlist statuses (ported from the legacy static data). */
export const banlistStatusOrder = [
  'banned',
  'banned-in-bo1',
  'suspended',
  'banned-as-commander',
  'banned-as-companion',
  'restricted',
  'score',
  'game-changer',
  'legal',
  'unavailable',
] as const;

/** Display sort order of banlist group sources; null sorts last = ordinary authored bans. */
export const banlistSourceOrder = ['ante', 'offensive', 'conspiracy', 'unfinity', 'legendary', null] as const;
