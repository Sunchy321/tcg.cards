/** Keeps report detail lists small enough to render without losing any rows. */
export const reportPageSize = 50;

/** Returns one bounded page and clamps its index to the available report rows. */
export function pageSlice<T>(items: readonly T[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / reportPageSize));
  const candidate = Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1;
  const page = Math.min(Math.max(candidate, 1), pageCount);
  const start = (page - 1) * reportPageSize;

  return {
    page,
    pageCount,
    rows: items.slice(start, start + reportPageSize),
  };
}
