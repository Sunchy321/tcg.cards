import { fileURLToPath } from 'url';
import { IconUsageScanner } from '@nuxt/icon/utils';
import { useNuxt } from 'nuxt/kit';

export default defineNuxtConfig({
  extends: ['@tcg-cards/ui'],

  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/icon'],

  devtools: { enabled: true },

  devServer: { port: 3003 },

  app: {
    head: {
      meta: [
        { name: 'theme-color', content: '#1e1412' },
      ],
    },
  },

  runtimeConfig: {

    public: {
      assetBaseUrl: process.env.ASSET_BASE_URL ?? 'https://asset.tcg.cards',
      mainSiteUrl: process.env.MAIN_SITE_URL ?? 'http://localhost:3000',
    },
  },

  alias: {
    '#shared': fileURLToPath(new URL('./node_modules/@tcg-cards/shared/src', import.meta.url)),
    '#model':  fileURLToPath(new URL('./node_modules/@tcg-cards/model/src', import.meta.url)),
    '#search': fileURLToPath(new URL('./node_modules/@tcg-cards/search/src', import.meta.url)),
    '#db':     fileURLToPath(new URL('./node_modules/@tcg-cards/db/src', import.meta.url)),
    '#schema': fileURLToPath(new URL('./node_modules/@tcg-cards/db/src/schema', import.meta.url)),
  },

  css: ['~/assets/css/main.css'],

  routeRules: {
    '/': { prerender: true },
  },

  compatibilityDate: '2025-07-15',

  nitro: {
    preset: 'cloudflare_module',

    cloudflare: {
      deployConfig: true,
      nodeCompat:   true,
    },
  },

  icon: {
    provider:      'none',
    serverBundle:  false,
    fallbackToApi: false,
    collections:   ['lucide', 'simple-icons', 'i'],
    clientBundle:  {
      icons: [
        'simple-icons:github',
      ],
      scan: {
        globInclude:       ['app/**/*.{vue,ts,js,jsx,tsx}'],
        ignoreCollections: ['i'],
      },
      includeCustomCollections: true,
    },
  },

  hooks: {
    'modules:done'() {
      const nuxt = useNuxt();

      nuxt.hook('icon:clientBundleIcons', icons => {
        // Includes icon names read from Nuxt UI configuration at runtime.
        const scanner = new IconUsageScanner({ ignoreCollections: ['i'] });
        scanner.extractFromCode(JSON.stringify(nuxt.options.appConfig), icons);
      });
    },
  },

  i18n: {
    defaultLocale: 'zhs',
    locales:       [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'zhs', language: 'zh-CN', name: 'Chinese (Simplified)' },
    ],
    strategy: 'no_prefix',
  },

  fonts: {
    providers: {
      bunny:       false,
      fontshare:   false,
      google:      false,
      googleicons: false,
    },
  },
});
