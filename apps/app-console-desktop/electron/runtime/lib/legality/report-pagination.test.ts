import { describe, expect, test } from 'bun:test';

import { pageSlice, reportPageSize } from '../../../../src/components/legality/report-pagination';

describe('legality report pagination', () => {
  test('renders a bounded slice of a full calculation report', () => {
    const rows = Array.from({ length: 181_268 }, (_, index) => index);
    const first = pageSlice(rows, 1);
    const last = pageSlice(rows, first.pageCount);

    expect(reportPageSize).toBe(50);
    expect(first.rows).toEqual(Array.from({ length: 50 }, (_, index) => index));
    expect(first.pageCount).toBe(3_626);
    expect(last.page).toBe(3_626);
    expect(last.rows).toEqual(Array.from({ length: 18 }, (_, index) => 181_250 + index));
  });

  test('clamps requested pages to the report bounds', () => {
    expect(pageSlice(['first', 'last'], 0)).toEqual({ page: 1, pageCount: 1, rows: ['first', 'last'] });
    expect(pageSlice(Array.from({ length: 51 }, (_, index) => index), 99)).toEqual({
      page:      2,
      pageCount: 2,
      rows:      [50],
    });
  });
});
