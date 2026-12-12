import { yugiohLocale } from '@tcg-cards/model/user-config';

export default defineAppConfig({
  ui: {
    colors: {
      primary: 'yugioh',
      neutral: 'stone',
    },
  },

  gameId: 'yugioh',

  locales: yugiohLocale.options,

  appIcon: 'i:yugioh-logo',
});
