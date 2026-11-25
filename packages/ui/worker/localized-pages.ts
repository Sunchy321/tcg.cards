const localeCookie = 'i18n_redirected';
const configCookie = 'tcg_global_config';

export const interfaceLocales = ['en', 'zhs'] as const;

/** Identifies a supported interface language. */
type Locale = (typeof interfaceLocales)[number];

/** Locates build artifacts for one interface language. */
export function localizedAssetPath(locale: Locale, path: string): string {
  return `/__localized/${locale}${path}`;
}

/** Validates language values before using them in SSR or asset paths. */
function asLocale(value: unknown): Locale | undefined {
  return value === 'en' || value === 'zhs' ? value : undefined;
}

/** Reads the explicitly saved language without applying global config defaults. */
function savedLocale(cookie: string | undefined): Locale | undefined {
  if (!cookie) {
    return undefined;
  }

  try {
    return asLocale(JSON.parse(decodeURIComponent(cookie))?.lang);
  } catch {
    return undefined;
  }
}

/** Chooses a supported language from browser preferences in quality order. */
function browserLocale(header: string): Locale {
  let best: Locale = 'en';
  let bestQuality = 0;
  for (const entry of header.toLowerCase().split(',')) {
    const [tag, ...parameters] = entry.trim().split(';');
    const language = tag?.trim().split('-')[0];
    const qualityParam = parameters.find(parameter => parameter.trim().startsWith('q='));
    const quality = qualityParam == null ? 1 : Number(qualityParam.trim().slice(2));

    if ((language === 'en' || language === 'zh') && quality > bestQuality && quality <= 1) {
      best = language === 'zh' ? 'zhs' : 'en';
      bestQuality = quality;
    }
  }
  return best;
}

/** Serves a configured public page from the build assets or falls back to SSR. */
export async function serveLocalizedPage(
  request: Request,
  paths: readonly string[],
  readAsset: (url: URL) => Promise<Response>,
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== 'GET' || !paths.includes(url.pathname)) {
    return render(request);
  }

  const cookies = (request.headers.get('Cookie') ?? '').split(';').map(cookie => cookie.trim()).filter(Boolean);
  const priorLocale = asLocale(cookies.find(cookie => cookie.startsWith(`${localeCookie}=`))?.slice(localeCookie.length + 1));
  const config = cookies.find(cookie => cookie.startsWith(`${configCookie}=`))?.slice(configCookie.length + 1);
  const locale = savedLocale(config) ?? priorLocale ?? browserLocale(request.headers.get('Accept-Language') ?? '');
  const headers = new Headers(request.headers);
  const otherCookies = cookies.filter(cookie => !cookie.startsWith(`${localeCookie}=`));
  headers.set('Cookie', [...otherCookies, `${localeCookie}=${locale}`].join('; '));

  // Keep SSR when the URL, cookies, or headers can change the rendered page.
  const canServeAsset = !url.search
    && otherCookies.every(cookie => cookie.startsWith(`${configCookie}=`))
    && !headers.has('Authorization') && !headers.has('Range');
  const asset = canServeAsset ? await readAsset(new URL(localizedAssetPath(locale, url.pathname), url)).catch(() => undefined) : undefined;
  const response = asset?.status === 200 ? asset : await render(new Request(request, { headers }));
  const responseHeaders = new Headers(response.headers);
  if (response.status !== 200 || !responseHeaders.get('Content-Type')?.startsWith('text/html')) {
    return response;
  }

  responseHeaders.set('Cache-Control', 'private, no-store');
  if (priorLocale !== locale) {
    responseHeaders.append('Set-Cookie', `${localeCookie}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: responseHeaders });
}
