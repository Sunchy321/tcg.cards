import { mainLocale } from '#model/pokemon/schema/basic';

export default defineAppConfig({
  ui: {
    colors: {
      primary: 'pokemon',
      neutral: 'slate',
    },
  },

  gameId: 'pokemon',

  appIcon: 'i:pokemon-logo',

  locales: mainLocale.options,
});
