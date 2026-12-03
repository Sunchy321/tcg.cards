import { describe, expect, test } from 'bun:test';
import { serveLocalizedPage } from './localized-pages';
import sites from './localized-sites.json';

/** Creates a successful HTML response to represent a built asset. */
function html(content: string) {
  return new Response(content, { headers: { 'Content-Type': 'text/html' } });
}

describe('localized static pages', () => {
  test('serves each language directly and remembers the first visit', async () => {
    const readAsset = async (url: URL) => html(url.pathname);
    const render = async () => {
      throw Error('unexpected SSR');
    };
    const url = 'https://magic.tcg.cards/data-sources';

    for (const [language, locale] of [['en;q=0.5, zh-CN;q=0.9', 'zhs'], ['en-US', 'en']]) {
      const request = new Request(url, { headers: { 'Accept-Language': language } });
      const response = await serveLocalizedPage(request, sites['site-magic'].paths, readAsset, render);
      expect(await response.text()).toBe(`/__localized/${locale}/data-sources`);
      expect(response.headers.get('Set-Cookie')).toContain(`i18n_redirected=${locale}`);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    }
  });

  test('serves the main homepage and leaves its settings to Nitro', async () => {
    const readAsset = async (url: URL) => html(url.pathname);
    const render = async (request: Request) => html(new URL(request.url).pathname);
    const main = new Request('https://tcg.cards/', { headers: { 'Accept-Language': 'zh-CN' } });
    const mainResponse = await serveLocalizedPage(main, sites['site-main'].paths, readAsset, render);
    expect(await mainResponse.text()).toBe('/__localized/zhs/');
    const settings = new Request('https://tcg.cards/settings');
    const settingsResponse = await serveLocalizedPage(settings, sites['site-main'].paths, readAsset, render);
    expect(await settingsResponse.text()).toBe('/settings');
    expect(settingsResponse.headers.has('Set-Cookie')).toBe(false);
  });

  test('renders a search-prefilled homepage with the selected language', async () => {
    const request = new Request('https://tcg.cards/?%71=dragon', {
      headers: { 'Accept-Language': 'zh-CN' },
    });
    const response = await serveLocalizedPage(
      request,
      sites['site-main'].paths,
      async url => html(url.pathname),
      async input => html(`${new URL(input.url).searchParams.get('q')}; ${input.headers.get('Cookie')}`),
    );
    expect(await response.text()).toBe('dragon; i18n_redirected=zhs');
  });

  test('serves the explicit preference as a static asset', async () => {
    const config = encodeURIComponent(JSON.stringify({ lang: 'en' }));
    const response = await serveLocalizedPage(new Request('https://magic.tcg.cards/data-sources', {
      headers: { Cookie: `tcg_global_config=${config}; i18n_redirected=zhs` },
    }), sites['site-magic'].paths, async url => html(url.pathname), async () => { throw Error('unexpected SSR'); });
    expect(await response.text()).toBe('/__localized/en/data-sources');
    expect(response.headers.get('Set-Cookie')).toContain('i18n_redirected=en');
  });

  test('passes session requests to SSR with the selected language', async () => {
    const response = await serveLocalizedPage(new Request('https://magic.tcg.cards/data-sources', {
      headers: { 'Cookie': 'example_session=1; i18n_redirected=zhs', 'Accept-Language': 'en-US' },
    }), sites['site-magic'].paths, async () => { throw Error('unexpected asset request'); }, async request => html(request.headers.get('Cookie') ?? ''));
    expect(await response.text()).toContain('i18n_redirected=zhs');
    expect(response.headers.has('Set-Cookie')).toBe(false);
  });
});
