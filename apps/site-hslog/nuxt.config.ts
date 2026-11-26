export default defineNuxtConfig({
  extends: ['@tcg-cards/ui'],

  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/icon'],

  ssr: false,

  devtools: { enabled: true },

  devServer: { port: 3006 },

  app: {
    head: {
      meta: [
        { name: 'theme-color', content: '#0e1116' },
      ],
    },
  },

  experimental: {
    typedPages: true,
  },

  css: ['~/assets/css/main.css', '~/assets/css/reader.css'],

  routeRules: {
    '/': { prerender: true },
  },

  compatibilityDate: '2025-07-15',

  nitro: {
    preset:     'cloudflare_module',
    cloudflare: {
      deployConfig: true,
      nodeCompat:   true,
    },
  },

  i18n: {
    defaultLocale: 'zhs',
    locales:       [
      { code: 'en', language: 'en-US', name: 'English', file: 'en.ts' },
      { code: 'zhs', language: 'zh-CN', name: '简体中文', file: 'zhs.ts' },
    ],
    strategy:              'no_prefix',
    detectBrowserLanguage: {
      useCookie:  true,
      redirectOn: 'root',
    },
  },

  fonts: {
    providers: {
      fontsource:  false,
      bunny:       false,
      fontshare:   false,
      google:      false,
      googleicons: false,
    },
  },
});
