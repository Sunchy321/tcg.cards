export default {
  intro: {
    magic: 'Magic: The Gathering game info',
  },
  catalog: {
    'catalog':     'List supported magic catalogs',
    'category':    'Card categories',
    'rarity':      'Rarities',
    'layout':      'Card layouts',
    'locale':      'Supported locales',
    'legality':    'Legalities',
    'format':      'Formats',
    'color':       'Colors',
    'mana-symbol': 'Mana symbols',
    'symbol':      'All symbols',
  },
  card: {
    summary: 'Get a card view by ID, locale and part index',
    random:  'Get a random card ID',
    named:   'Get a card ID by exact localized name',
  },
  announcement: {
    list:   'List announcements ordered by date descending',
    detail: 'Get an announcement by id',
  },
  format: {
    list: 'Get list of formats',
    full: 'Get full format info',
  },
  print: {
    basic: 'Get a print by card, set, number, language and part index',
  },
  set: {
    detail: 'Get a set by id',
  },
  rule: {
    content:  'Get the saved rule entries in original document order, with hierarchy and text markers. Missing translations are omitted.',
    list:     'List published rulebooks.',
    meta:     'Get release metadata, saved text statistics and original file information. Omitted version and language select the latest release and its original language.',
    text:     'Get the saved rules as UTF-8 plain text with rule numbering and a blank line between entries. Missing translations are omitted.',
    versions: 'List the published releases of a rulebook and their available languages, newest first.',
  },
};
