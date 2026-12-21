import { describe, expect, test } from 'bun:test';

import {
  cardLookupLinks,
  externalLinkLanguageScope,
  externalLinkPlatformOrder,
} from './external-link';

describe('Pokémon external card lookup links', () => {
  test('maps internal locales to TCGdex language scopes', () => {
    expect(externalLinkLanguageScope('zhs')).toBe('zh-cn');
    expect(externalLinkLanguageScope('zht')).toBe('zh-tw');
    expect(externalLinkLanguageScope('mx')).toBe('es-mx');
    expect(externalLinkLanguageScope('en')).toBe('en');
    expect(externalLinkLanguageScope('ja')).toBe('ja');
  });

  test('builds search links from card name, number and locale', () => {
    expect(cardLookupLinks({ name: 'Pikachu', number: '15/17†', locale: 'en' })).toEqual([
      {
        platform: 'pokemontcg-io',
        url:      'https://api.pokemontcg.io/v2/cards?q=name%3A%22Pikachu%22',
      },
      {
        platform: 'tcgdex',
        url:      'https://api.tcgdex.net/v2/en/cards?name=Pikachu',
      },
      {
        platform: 'tcgplayer',
        url:      'https://www.tcgplayer.com/search/pokemon/product?q=Pikachu%2015%2F17',
      },
      {
        platform: 'cardmarket',
        url:      'https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=Pikachu%2015%2F17',
      },
    ]);
    expect(cardLookupLinks({ name: '皮卡丘', number: null, locale: 'zhs' })[1]!.url)
      .toBe('https://api.tcgdex.net/v2/zh-cn/cards?name=%E7%9A%AE%E5%8D%A1%E4%B8%98');
    expect(cardLookupLinks({ name: '', number: '1/10', locale: 'en' })).toEqual([]);
    expect(externalLinkPlatformOrder).toEqual(['pokemontcg-io', 'tcgdex', 'tcgplayer', 'cardmarket']);
  });
});
