export default {
  pokemon: {
    $self:    'Pokémon TCG',
    advanced: 'Advanced search',
    sets:     'Expansions',
    news:     'News',

    detail: {
      notFoundTitle:   'Card not found',
      notFoundMessage: 'This card could not be found.',
      noText:          'No card text available.',
      showingLanguage: 'Showing {language} card text',
      set:             'Set',
      number:          'Number',
      rarity:          'Rarity',
      printLanguage:   'Print language',
      release:         'Release:',
      showAllSets:     'Show all ({n} sets)',
      cardJson:        'Card JSON',
      printJson:       'Print JSON',
      links:           {
        'title':         'External links',
        'pokemontcg-io': 'PokémonTCG.io',
        'tcgdex':        'TCGdex',
        'tcgplayer':     'TCGplayer',
        'cardmarket':    'Cardmarket',
      },
    },
  },

  lang: {
    '$self': 'English',

    'en':  'English',
    'de':  'German',
    'es':  'Spanish',
    'fr':  'French',
    'id':  'Indonesian',
    'it':  'Italian',
    'ja':  'Japanese',
    'ko':  'Korean',
    'mx':  'Mexican Spanish',
    'nl':  'Dutch',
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

  search: {
    error: {
      'unknown-token':   'unknown token',
      'unknown-command': 'unknown command {name}',
      'mixed-separator': '"{value}" mixes separators — use only one kind of separator per value',
      'empty-term':      '"{value}" contains an empty item — check for a stray separator (no space is allowed after a separator)',
      'fallback':        'The query could not be parsed — please review the syntax',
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
    $self:       'Settings',
    account:     'Account',
    notLoggedIn: 'You are not logged in.',

    login:              'Login',
    loginFailed:        'Login failed',
    loginSuccess:       'Logged in successfully',
    loginRequired:      'Please log in to access account settings.',
    logout:             'Logout',
    logoutSuccess:      'Logged out successfully',
    register:           'Register',
    registerFailed:     'Registration failed',
    registerSuccess:    'Account created successfully',
    createAccount:      'Create an account',
    alreadyHaveAccount: 'Already have an account?',

    profile:     'Profile',
    displayName: 'Display Name',
    email:       'Email',
    password:    'Password',

    emailPlaceholder:       'your{\'@\'}email.com',
    passwordPlaceholder:    'Enter your password',
    namePlaceholder:        'Your name',
    newPasswordPlaceholder: 'At least 8 characters',

    changePassword:  'Change Password',
    currentPassword: 'Current password',
    newPassword:     'New password',
    passwordUpdated: 'Password updated successfully',

    save:          'Save',
    updateSuccess: 'Updated successfully',
    updateFailed:  'Update failed',

    dangerZone: 'Danger Zone',

    role: {
      owner:     'Owner',
      admin:     'Admin',
      gameAdmin: 'Game Admin',
      user:      'User',
    },

    general: {
      $self:      'General',
      uiLanguage: 'Interface Language',
      theme:      'Theme',
      themeLight: 'Light',
      themeDark:  'Dark',
      themeAuto:  'Auto',
    },

    game: {
      $self:            'Game',
      language:         'Game Language',
      searchLayout:     'Search Layout',
      searchLayoutGrid: 'Grid',
      searchLayoutList: 'List',
      setAsDefault:     'Set as Default',
      resetToDefault:   'Reset to Default',
    },
  },
};
