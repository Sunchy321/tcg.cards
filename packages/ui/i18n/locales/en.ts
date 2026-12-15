export default {
  banHistory: {
    saveSvg:    'Save SVG',
    savePng:    'Save PNG',
    saveFailed: 'Could not save the chart. Please try again.',
    cards:      'card | cards',
    change:     '{delta} vs. previous',
    same:       'Unchanged',
    tighter:    'Tighter',
    easier:     'Looser',
    total:      'Total {count}',
    first:      'Initial list',
  },
  search: {
    error: {
      'unknown-token':        'unknown token',
      'unknown-command':      'unknown command {name}',
      'mixed-separator':      '"{value}" mixes separators — use only one kind of separator per value',
      'empty-term':           '"{value}" contains an empty item — check for a stray separator (no space is allowed after a separator)',
      'fallback':             'The query could not be parsed — please review the syntax',
      'invalid-query':        'The query value is invalid — check the values you entered',
      'invalid-operator':     'Unsupported operator',
      'invalid-regex':        'Invalid regular expression',
      'unknown-action':       'Unknown search type',
      'empty-input':          'Enter a search query',
      'not-toplevel-command': 'This command can only be used at the top level',
      'invalid-command-kind': 'Invalid command kind',
      'no-raw-command':       'Bare-term search is not supported here',
      'no-pattern-match':     'The query pattern does not match',
    },

    separator: {
      '&': 'and',
      '|': 'or',
    },

    operator: {
      'match':            ' matches ',
      'has-print':        ' has a print of ',
      'not-match':        ' doesn\'t match',
      'not-has-print':    ' has no print of ',
      'equal':            ' is equal to ',
      'not-equal':        ' isn\'t equal to ',
      'less-than':        ' is less than',
      'less-or-equal':    ' is less than or equal to ',
      'greater-than':     ' is greater than',
      'greater-or-equal': ' is greater than or equal to ',

      'include':     ' includes ',
      'not-include': ' doesn\'t include ',
      'is':          ' is ',
      'is-not':      ' isn\'t ',

      'count-is':               ' count is ',
      'count-is-not':           ' count isn\'t ',
      'count-greater-than':     ' count is greater than ',
      'count-greater-or-equal': ' count is greater than or equal to ',
      'count-less-than':        ' count is less than ',
      'count-less-or-equal':    ' count is less than or equal to ',

      'fully-match':     ' fully matches',
      'not-fully-match': ' doesn\'t fully match',
    },

    qualifier: {
      '!': 'not',
    },
  },
  settings: {
    $self:                  'Settings',
    account:                'Account',
    login:                  'Login',
    loginFailed:            'Login failed',
    loginSuccess:           'Logged in successfully',
    loginRequired:          'Please log in to view account settings.',
    logout:                 'Logout',
    logoutSuccess:          'Logged out successfully',
    register:               'Register',
    registerFailed:         'Registration failed',
    registerSuccess:        'Account created successfully',
    createAccount:          'Create an account',
    alreadyHaveAccount:     'Already have an account?',
    displayName:            'Display name',
    email:                  'Email',
    password:               'Password',
    namePlaceholder:        'Your name',
    emailPlaceholder:       'Your email address',
    passwordPlaceholder:    'Enter your password',
    newPasswordPlaceholder: 'At least 8 characters',
    changePassword:         'Change password',
    currentPassword:        'Current password',
    newPassword:            'New password',
    passwordUpdated:        'Password updated successfully',
    save:                   'Save',
    updateSuccess:          'Updated successfully',
    updateFailed:           'Update failed',
    role:                   {
      owner:     'Owner',
      admin:     'Administrator',
      gameAdmin: 'Game administrator',
      user:      'User',
    },
    general: {
      $self:      'General',
      uiLanguage: 'Interface language',
      theme:      'Theme',
      themeLight: 'Light',
      themeDark:  'Dark',
      themeAuto:  'Automatic',
    },
    game: {
      $self:    'Game',
      language: 'Game language',
    },
  },

  yugioh: {
    detail: {
      changeHistory:     'Restriction history',
      formatLegality:    'Format legality',
      allFormats:        'All formats',
      cardLanguage:      'Card language',
      translationSource: 'Translation source',
    },
    settings: {
      cardLanguage:         'Card language',
      sourceOrder:          'Translation source priority',
      sourceOrderHelp:      'Drag the source tiles left or right to set their priority for each language.',
      sourceOrderForLocale: 'Translation sources for {locale}',
      sourceItemAriaLabel:  '{source}, priority {position}. Use the left and right arrow keys to reorder.',
      sourceStandard:       'Standard translation',
      sourceMasterDuel:     'Master Duel',
      sourceYgopro:         'YGOPRO',
      sourceNwbbs:          'NWBBS',
      sourceCnocg:          'CNOCG',
      sourceBabelcdb:       'BabelCDB',
    },
    search: {
      '$self':       'Card search',
      'emptyQuery':  'Enter a keyword to search cards',
      'hint':        'Search by card name, card text, or pendulum text.',
      'noResult':    'No matching cards found.',
      'failed':      'Search failed. Please try again later.',
      'resultCount': '{count} cards',
      'loading':     'Searching…',
      'previous':    'Previous',
      'next':        'Next',

      'full-command': {
        raw: 'Name contains {value}',
      },

      'command': {
        'name':          'Name',
        'text':          'Text',
        'pendulum-text': 'Pendulum text',
        'lang':          'Language',
        'ambit':         'Card pool',
      },
      'parameter': {
        lang: {
          ja:  'Japanese',
          en:  'English',
          zhs: 'Simplified Chinese',
          ae:  'Asian English',
          ko:  'Korean',
          fr:  'French',
          de:  'German',
          it:  'Italian',
          es:  'Spanish',
          pt:  'Portuguese',
        },
        ambit: {
          primary:    'Standard',
          additional: 'Additional',
          full:       'All',
        },
      },
    },
  },

  cardArtistCredit: 'Artist · {name}',

  statusGuide: {
    title:         'Status Icon Guide',
    scoreValue:    'Score: {score}',
    facetsTrigger: 'View {name} categories',
    groups:        {
      legality:    'Legality',
      cardUpdates: 'Card Updates',
      other:       'Other',
    },
    yugioh: {
      'banned': {
        name:        'Forbidden',
        description: 'You cannot include this card in your Deck.',
      },
      'restricted': {
        name:        'Limited',
        description: 'You may include up to 1 copy across your Main, Extra and Side Decks combined.',
      },
      'semi-restricted': {
        name:        'Semi-Limited',
        description: 'You may include up to 2 copies across your Main, Extra and Side Decks combined.',
      },
      'legal': {
        name:        'Unlimited',
        description: 'The format’s normal rules apply, usually allowing up to 3 copies in total.',
      },
    },
    statuses: {
      'banned': {
        name:        'Banned',
        description: 'This card is prohibited in the format.',
      },
      'banned-as-commander': {
        name:        'Banned as Commander',
        description: 'This card cannot be your commander. You may still include it elsewhere in your deck if it meets the other deck-building rules.',
      },
      'banned-as-companion': {
        name:        'Banned as Companion',
        description: 'This card cannot be your chosen companion. You may still include it in your deck if it meets the other deck-building rules.',
      },
      'banned-in-bo1': {
        name:        'Banned in BO1',
        description: 'This card is banned in best-of-one matches.',
      },
      'banned-in-card-pool': {
        name:        'Banned in Card Pool',
        description: 'This card is excluded from the random card pool. Other ways of obtaining it depend on the format and card effects.',
      },
      'banned-in-deck': {
        name:        'Banned in Deck',
        description: 'This card cannot be added to a deck, but can still be randomly generated during play.',
      },
      'suspended': {
        name:        'Suspended',
        description: 'This card is temporarily unavailable for deck building in the format.',
      },
      'nerf': {
        name:        'Nerf',
        description: 'The card was made weaker in a balance update.',
      },
      'bugged': {
        name:        'Bugged',
        description: 'The card has a known issue that affects how it works.',
      },
      'restricted': {
        name:        'Restricted',
        description: 'You may include at most one copy of this card in your deck, including the sideboard.',
      },
      'minor': {
        name:        'Minor',
        description: 'Supporting content available directly during play, usually outside the format’s main pool.',
      },
      'tweak': {
        name:        'Tweak',
        description: 'The card received a balance adjustment that can include both buffs and nerfs.',
      },
      'rework': {
        name:        'Rework',
        description: 'The card’s abilities or how it plays changed substantially.',
      },
      'legal': {
        name:        'Legal',
        description: 'This card is available under the format’s normal rules.',
      },
      'buff': {
        name:        'Buff',
        description: 'The card was made stronger in a balance update.',
      },
      'bugfix': {
        name:        'Bug Fix',
        description: 'An issue affecting the card was fixed.',
      },
      'game-changer': {
        name:        'Game Changer',
        description: 'This card counts toward the Game Changer limit for your Commander bracket.',
      },
      'derived': {
        name:        'Derived',
        description: 'This card can be created during play by another card in the same format.',
      },
      'revert': {
        name:        'Revert',
        description: 'A previous change to the card was undone.',
      },
      'text-fix': {
        name:        'Text Fix',
        description: 'An error in the card text was corrected.',
      },
      'text-adjust': {
        name:        'Text Adjustment',
        description: 'The wording of the card text was updated.',
      },
      'score': {
        name:        'Score',
        description: 'The number shows the card’s point value in formats that use a points list.',
      },
      'extend': {
        name:        'Set Expansion',
        description: 'New cards were released as an addition to an existing set.',
      },
      'cosmetic': {
        name:        'Cosmetic Only',
        description: 'This card changes appearance only and does not affect gameplay.',
      },
      'unavailable': {
        name:        'Unavailable',
        description: 'This card is outside the format’s available card pool, for example because it has rotated out.',
      },
      'unknown': {
        name:        'Unknown Status',
        description: 'The status is unknown.',
      },
      'format_birth': {
        name:        'Format Launch',
        description: 'The format became available for play.',
      },
      'format_death': {
        name:        'Format Retirement',
        description: 'The format stopped being available for play.',
      },
    },
  },

  header: {
    settings: 'Settings',
  },

  searchBox: {
    label: 'Search cards',
  },

  seriesCatalog: {
    title:        'Sets',
    types:        'Set types',
    all:          'All sets',
    major:        'Major set',
    majorOnly:    'Major sets only',
    search:       'Search set names or codes…',
    year:         'Release year',
    allYears:     'All years',
    undated:      'Date unknown',
    sort:         'Sort order',
    newest:       'Release: newest first',
    oldest:       'Release: oldest first',
    byName:       'Name: A → Z',
    total:        '{count} sets',
    clear:        'Clear filters',
    name:         'Set name',
    code:         'Code',
    type:         'Type',
    releaseDate:  'Release date',
    parent:       'Part of',
    children:     '{count} subsets',
    childrenOf:   'Subsets of {name}',
    removeParent: 'Remove subset filter',
    loading:      'Loading sets…',
    loadFailed:   'Unable to load sets. Please try again.',
    retry:        'Retry',
    empty:        'No matching sets. Try changing the search or filters.',
    range:        '{start}–{end} of {total}',
    pageSize:     'Sets per page',
    perPage:      '{count} per page',
    other:        'Other',
  },

  footer: {
    dataSources: 'Data Sources',
  },

  announcement: {
    empty:         'No announcements yet',
    itemCountUnit: 'entries',
  },

  ambit: {
    primary:    'Primary',
    additional: 'Additional',
    full:       'Full',
    widened:    'Widened: {level}',
  },

  locale: {
    '$self': 'English',

    'en':  'English',
    'de':  'German',
    'es':  'Spanish',
    'fr':  'French',
    'it':  'Italian',
    'ja':  'Japanese',
    'ko':  'Korean',
    'mx':  'Mexican Spanish',
    'pl':  'Polish',
    'pt':  'Portuguese',
    'ru':  'Russian',
    'th':  'Thai',
    'zhs': 'Simplified Chinese',
    'zht': 'Traditional Chinese',
    'he':  'Hebrew',
    'la':  'Latin',
    'grc': 'Ancient Greek',
    'ar':  'Arabic',
    'sa':  'Sanskrit',
    'ph':  'Phyrexian',
    'dw':  'Dwarvish',
    'tlh': 'Klingon',

    'en:asia': 'English (Asia)',
    'zhs:pro': 'Simplified Chinese (YGOPro)',
    'zhs:nw':  'Simplified Chinese (NW)',
    'zhs:cn':  'Simplified Chinese (CNOCG)',
    'zhs:md':  'Simplified Chinese (Master Duel)',
  },
};
