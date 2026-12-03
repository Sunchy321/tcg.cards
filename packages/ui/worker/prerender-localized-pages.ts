import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { interfaceLocales, localizedAssetPath } from './localized-pages';

/** Generates localized assets for the site's public paths with the same Nuxt bundle. */
export async function prerenderLocalizedPages(site: {
  hostname: string;
  paths:    readonly string[];
}, serverDir: string, publicDir: string): Promise<void> {
  // Nitro uses this same generated entry to prerender the other routes.
  const { localFetch } = await import(pathToFileURL(join(serverDir, 'index.mjs')).href) as {
    localFetch: (path: string, init: { headers: Record<string, string> }) => Promise<Response>;
  };

  for (const path of site.paths) {
    for (const locale of interfaceLocales) {
      const init = {
        headers: {
          'cookie':            `i18n_redirected=${locale}`,
          'host':              site.hostname,
          'x-forwarded-proto': 'https',
        },
      };
      const response = await localFetch(path, init);
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/html')) {
        throw new Error(`Cannot prerender ${path} in ${locale}: ${response.status}`);
      }

      let html = await response.text();
      const assetPath = localizedAssetPath(locale, path);
      const htmlFile = join(publicDir, assetPath.endsWith('/') ? `${assetPath}index.html` : `${assetPath}.html`);

      // Nitro keeps only the most recent payload for a path. Save it before the next language.
      const payloadPath = `${path.replace(/\/$/, '')}/_payload.json`;
      if (html.includes(payloadPath)) {
        const localizedPayloadPath = `${assetPath.replace(/\/$/, '')}/_payload.json`;
        const payload = await localFetch(payloadPath, init);
        if (!payload.ok || !payload.headers.get('Content-Type')?.includes('application/json')) {
          throw new Error(`Cannot prerender payload for ${path} in ${locale}: ${payload.status}`);
        }
        const payloadFile = join(publicDir, localizedPayloadPath);
        await mkdir(dirname(payloadFile), { recursive: true });
        await writeFile(payloadFile, Buffer.from(await payload.arrayBuffer()));
        html = html.replaceAll(payloadPath, localizedPayloadPath);
      }

      await mkdir(dirname(htmlFile), { recursive: true });
      await writeFile(htmlFile, html);
    }
  }
}
