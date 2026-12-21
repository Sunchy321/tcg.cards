import type { ExternalLinkPlatform } from '@tcg-cards/model/pokemon/schema/external-link';

/** Display order for external card lookup links. */
export const externalLinkPlatformOrder: readonly ExternalLinkPlatform[] = [
  'pokemontcg-io',
  'tcgdex',
  'tcgplayer',
  'cardmarket',
];

/** Maps an internal card locale to the language scope used by TCGdex identifiers. */
export function externalLinkLanguageScope(locale: string): string {
  switch (locale) {
  case 'zhs': return 'zh-cn';
  case 'zht': return 'zh-tw';
  case 'mx': return 'es-mx';
  default: return locale;
  }
}

/** Search query text describing one card for external lookup sites. */
function lookupQueryText(name: string, number: string | null): string {
  const cleanName = name.trim();
  const cleanNumber = (number ?? '').replace(/[†‡]+$/g, '').trim();
  return [cleanName, cleanNumber].filter(part => part.length > 0).join(' ');
}

/** Builds external card lookup search links from existing card data. */
export function cardLookupLinks(input: {
  name:   string;
  number: string | null;
  locale: string;
}): Array<{ platform: ExternalLinkPlatform, url: string }> {
  const name = input.name.trim();
  if (name.length === 0) return [];
  const query = encodeURIComponent(lookupQueryText(name, input.number));
  const pokemontcgQuery = encodeURIComponent(`name:"${name.replaceAll('"', '')}"`);
  const tcgdexScope = encodeURIComponent(externalLinkLanguageScope(input.locale));
  return [
    { platform: 'pokemontcg-io', url: `https://api.pokemontcg.io/v2/cards?q=${pokemontcgQuery}` },
    { platform: 'tcgdex', url: `https://api.tcgdex.net/v2/${tcgdexScope}/cards?name=${encodeURIComponent(name)}` },
    { platform: 'tcgplayer', url: `https://www.tcgplayer.com/search/pokemon/product?q=${query}` },
    { platform: 'cardmarket', url: `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${query}` },
  ];
}
