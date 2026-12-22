import type { Ambit } from '#search/ambit';

/** Restored search inputs read from the URL query string. */
export type SearchRouteQuery = {
  q:        string;
  page:     number;
  pageSize: number;
  lang:     string | null;
  ambit:    Ambit | null;
};

function firstQueryValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return undefined;
}

/** Parses one URL query into the page's search state without losing the query text. */
export function readSearchRouteQuery(query: Record<string, unknown>): SearchRouteQuery {
  const q = firstQueryValue(query.q) ?? '';
  const pageValue = Number(firstQueryValue(query.page));
  const pageSizeValue = Number(firstQueryValue(query.pageSize));
  const lang = firstQueryValue(query.lang) ?? null;
  const ambitRaw = firstQueryValue(query.ambit);
  const ambit = ambitRaw === 'primary' || ambitRaw === 'additional' || ambitRaw === 'full'
    ? ambitRaw
    : null;

  return {
    q,
    page:     Number.isFinite(pageValue) && pageValue >= 1 ? Math.floor(pageValue) : 1,
    pageSize: Number.isFinite(pageSizeValue) && pageSizeValue >= 1 && pageSizeValue <= 100
      ? Math.floor(pageSizeValue)
      : 100,
    lang: lang && lang.length > 0 ? lang : null,
    ambit,
  };
}
