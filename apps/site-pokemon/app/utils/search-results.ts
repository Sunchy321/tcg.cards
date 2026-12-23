import type { EssentialCardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import type { PokemonOrderField } from '@tcg-cards/model/pokemon/search/order';
import { normalizePokemonTypeToken } from '@tcg-cards/model/pokemon/search/tokens';
import type { CardImageResources } from '~/utils/card-image';

/** Layout modes available on the Pokémon search results page. */
export const SEARCH_LAYOUTS = ['grid', 'list', 'table'] as const;

/** One selectable search result layout mode. */
export type SearchLayout = typeof SEARCH_LAYOUTS[number];

/** Columns available in the Pokémon search results table. */
export type SearchTableColumnKey
  = | 'name'
    | 'set'
    | 'number'
    | 'rarity'
    | 'regulationMark'
    | 'hp'
    | 'type';

/** One search results table column with its localization key and optional sort field. */
export type SearchTableColumn = {
  key:        SearchTableColumnKey;
  labelKey:   string;
  sortField?: PokemonOrderField;
};

/** Ordered table columns, with sort fields only for columns backed by the order command. */
export const SEARCH_TABLE_COLUMNS: readonly SearchTableColumn[] = [
  { key: 'name', labelKey: 'pokemon.search.table.columnName', sortField: 'name' },
  { key: 'set', labelKey: 'pokemon.search.table.columnSet', sortField: 'set' },
  { key: 'number', labelKey: 'pokemon.search.table.columnNumber', sortField: 'number' },
  { key: 'rarity', labelKey: 'pokemon.search.table.columnRarity' },
  { key: 'regulationMark', labelKey: 'pokemon.search.table.columnRegulationMark' },
  { key: 'hp', labelKey: 'pokemon.search.table.columnHp', sortField: 'hp' },
  { key: 'type', labelKey: 'pokemon.search.table.columnType' },
];

/** Advances to the next search layout in cycle order. */
export function nextSearchLayout(current: SearchLayout): SearchLayout {
  const index = SEARCH_LAYOUTS.indexOf(current);
  return SEARCH_LAYOUTS[(index + 1) % SEARCH_LAYOUTS.length]!;
}

/** Adds or removes one table column while keeping definition order. */
export function toggleTableColumn(
  selected: readonly SearchTableColumnKey[],
  key: SearchTableColumnKey,
): SearchTableColumnKey[] {
  if (selected.includes(key)) {
    return selected.filter(item => item !== key);
  }

  return SEARCH_TABLE_COLUMNS
    .map(column => column.key)
    .filter(item => item === key || selected.includes(item));
}

/** Builds one table cell's display text for a compact search row. */
export function searchTableColumnText(
  card: EssentialCardSearchItem,
  key: SearchTableColumnKey,
  translateType: (token: string) => string = token => token,
): string {
  switch (key) {
  case 'name':
    return card.name ?? card.cardId;
  case 'set':
    return card.print.setName ?? card.print.set;
  case 'number':
    return card.print.number;
  case 'rarity':
    return card.print.rarity ?? '—';
  case 'regulationMark':
    return card.print.regulationMark ?? '—';
  case 'hp':
    return card.hp == null ? '—' : String(card.hp);
  case 'type':
    return card.types.length === 0
      ? '—'
      : card.types.map(type => translateType(normalizePokemonTypeToken(type))).join(', ');
  }
}

/** Builds the card detail path for one search result and its display print. */
export function searchCardDetailLink(
  item: Pick<EssentialCardSearchItem, 'cardId' | 'locale'> & {
    print: Pick<EssentialCardSearchItem['print'], 'set' | 'number'>;
  },
): string {
  const params = new URLSearchParams();
  if (item.locale != null) {
    params.set('locale', item.locale);
  }
  params.set('set', item.print.set);
  params.set('number', item.print.number);

  return `/card/${encodeURIComponent(item.cardId)}?${params.toString()}`;
}

/** Converts one compact search print image into the shared card image resource shape. */
export function searchPrintImageResources(
  image: EssentialCardSearchItem['print']['image'],
): CardImageResources {
  const dimensions = image.key != null && image.width != null && image.height != null
    ? { width: image.width, height: image.height }
    : null;

  return {
    defaultKey:        image.key,
    finishKeys:        {},
    defaultDimensions: dimensions,
    finishDimensions:  {},
  };
}
