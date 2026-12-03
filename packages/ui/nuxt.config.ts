import { fileURLToPath } from 'url';
import { basename } from 'node:path';
import localizedSites from './worker/localized-sites.json';
import { prerenderLocalizedPages } from './worker/prerender-localized-pages';

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@nuxt/icon',
    '@nuxtjs/i18n',
  ],

  devtools: {
    enabled: true,
  },

  app: {
    head: {
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      ],
    },
  },

  runtimeConfig: {
    public: {
      // Game sites that serve a /data-sources page override this to opt into the footer link.
      hasDataSourcesPage: false,
    },
  },

  css: ['~/assets/css/main.css'],

  alias: {
    '#model': fileURLToPath(new URL('./node_modules/@tcg-cards/model/src', import.meta.url)),
  },

  routeRules: {
    '/': { prerender: true },
  },

  hooks: {
    'nitro:init'(nitro) {
      const siteName = basename(nitro.options.rootDir) as keyof typeof localizedSites;
      const site = localizedSites[siteName];
      if (nitro.options.preset !== 'cloudflare-module' || !site) {
        return;
      }

      // The public URL must reach language selection rather than a default HTML file.
      for (const path of site.paths) {
        nitro.options.routeRules[path] = { ...nitro.options.routeRules[path], prerender: false };
      }

      nitro.options.alias['#localized-original-entry'] = nitro.options.entry;
      nitro.options.virtual['#localized-page-paths'] = `export default ${JSON.stringify(site.paths)};`;
      nitro.options.entry = fileURLToPath(new URL('./worker/entry.mjs', import.meta.url));

      // Initialize Nitro's prerenderer even when no monolingual routes remain.
      nitro.hooks.hook('prerender:routes', routes => {
        for (const path of site.paths) {
          routes.add(path);
        }
      });
      nitro.hooks.hook('prerender:init', renderer => {
        renderer.hooks.hook('compiled', () => prerenderLocalizedPages(
          site,
          renderer.options.output.serverDir,
          nitro.options.output.publicDir,
        ));
      });
    },
  },

  compatibilityDate: '2025-01-15',

  i18n: {
    locales: [
      { code: 'en', files: ['en.ts'] },
      { code: 'zhs', files: ['zhs.ts'] },
    ],
  },

  icon: {
    provider:          'server',
    customCollections: [
      {
        prefix:    'i',
        dir:       fileURLToPath(new URL('./app/assets/icons', import.meta.url)),
        recursive: true,
      },
    ],
  },
});
