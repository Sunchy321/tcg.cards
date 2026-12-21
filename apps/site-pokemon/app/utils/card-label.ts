/** Classification label groups translated for the card detail page. */
export type CardLabelCategory = 'kind' | 'subtype' | 'stage' | 'move';

/** i18n key prefix for each translated label group. */
const categoryPrefixes: Record<CardLabelCategory, string> = {
  kind:    'pokemon.kind',
  subtype: 'pokemon.subtype',
  stage:   'pokemon.stage',
  move:    'pokemon.moveLabel',
};

/** Known kind identifiers keyed by lowercased source value. */
const kindIds = new Map<string, string>([
  ['pokemon', 'pokemon'],
  ['trainer', 'trainer'],
  ['energy', 'energy'],
  ['card', 'card'],
]);

/** Known subtype labels keyed by lowercased source value. */
const subtypeIds = new Map<string, string>([
  ['basic energy', 'basicEnergy'],
  ['item', 'item'],
  ['pokémon tool', 'pokemonTool'],
  ['rocket\'s secret machine', 'rocketsSecretMachine'],
  ['special energy', 'specialEnergy'],
  ['special energy card', 'specialEnergyCard'],
  ['stadium', 'stadium'],
  ['stadium card', 'stadiumCard'],
  ['supporter', 'supporter'],
  ['technical machine', 'technicalMachine'],
  ['trainer', 'trainer'],
]);

/** Known stage labels keyed by lowercased source value, including foreign Basic variants. */
const stageIds = new Map<string, string>([
  ['baby', 'baby'],
  ['basic', 'basic'],
  ['base', 'basic'],
  ['básico', 'basic'],
  ['basis', 'basic'],
  ['podst.', 'basic'],
  ['たね', 'basic'],
  ['basic pokémon', 'basicPokemon'],
  ['break', 'break'],
  ['legend', 'legend'],
  ['level 2', 'level2'],
  ['lv.x', 'lvx'],
  ['mega', 'mega'],
  ['restored', 'restored'],
  ['stage 1', 'stage1'],
  ['stage 2', 'stage2'],
  ['vmax', 'vmax'],
  ['vstar', 'vstar'],
  ['v-union', 'vunion'],
]);

/** Known ability and attack labels across source languages keyed by lowercased source value. */
const moveLabelIds = new Map<string, string>([
  ['ability', 'ability'],
  ['abilty', 'ability'],
  ['abilità', 'ability'],
  ['fähigkeit', 'ability'],
  ['habilidad', 'ability'],
  ['habilidade', 'ability'],
  ['kemampuan spesial', 'ability'],
  ['talent', 'ability'],
  ['ความสามารถ', 'ability'],
  ['ความสามารถพิเศษ', 'ability'],
  ['특성', 'ability'],
  ['特性', 'ability'],
  ['特殊能力', 'ability'],
  ['ancient trait', 'ancientTrait'],
  ['古代能力', 'ancientTrait'],
  ['고대능력', 'ancientTrait'],
  ['gx', 'gx'],
  ['held item', 'heldItem'],
  ['poké-body', 'pokeBody'],
  ['포켓바디', 'pokeBody'],
  ['โปเกมอนบอดี้', 'pokeBody'],
  ['ポケボディー', 'pokeBody'],
  ['寶可體質', 'pokeBody'],
  ['pokemon power', 'pokePower'],
  ['pokémon power', 'pokePower'],
  ['poké-power', 'pokePower'],
  ['special powers', 'pokePower'],
  ['포켓파워', 'pokePower'],
  ['โปเกมอนพาวเวอร์', 'pokePower'],
  ['ポケパワー', 'pokePower'],
  ['寶可力量', 'pokePower'],
  ['vstar', 'vstar'],
  ['vstar power', 'vstarPower'],
  ['vstarパワー', 'vstarPower'],
  ['vstar力量', 'vstarPower'],
  ['พลังvstar', 'vstarPower'],
  ['きのみ', 'berry'],
  ['どうぐ', 'item'],
]);

/** Maps each label category to its canonical id map. */
const labelIdMaps: Record<CardLabelCategory, Map<string, string>> = {
  kind:    kindIds,
  subtype: subtypeIds,
  stage:   stageIds,
  move:    moveLabelIds,
};

/** Resolves one source classification value to an i18n message key, or null when unknown. */
export function cardLabelKey(category: CardLabelCategory, value: string): string | null {
  const normalized = value.trim().toLowerCase();
  const id = labelIdMaps[category].get(normalized);
  return id == null ? null : `${categoryPrefixes[category]}.${id}`;
}
