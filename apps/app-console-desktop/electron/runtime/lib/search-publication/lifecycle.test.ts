import { describe, expect, test } from 'bun:test';

import { runSearchActivationUnits, type SearchActivationUnit } from './lifecycle';

/** Builds one activation unit that records its invocation in the shared order list. */
function unit(
  key: SearchActivationUnit['key'],
  run: () => Promise<Record<string, unknown> | undefined>,
  order: string[],
): SearchActivationUnit {
  return {
    key,
    label: key,
    async activate() {
      order.push(`${key}:start`);
      try {
        return await run();
      } finally {
        order.push(`${key}:end`);
      }
    },
  };
}

describe('search activation lifecycle', () => {
  test('runs all three storage units independently and records their results', async () => {
    const order: string[] = [];
    const report = await runSearchActivationUnits([
      unit('postgres', async () => ({ rowCounts: { cards: 2 } }), order),
      unit('d1', async () => ({ batches: 3 }), order),
      unit('local', async () => ({ packages: 17 }), order),
    ]);

    expect(order).toEqual(['postgres:start', 'postgres:end', 'd1:start', 'd1:end', 'local:start', 'local:end']);
    expect(report.completed).toEqual(['postgres', 'd1', 'local']);
    expect(report.failed).toEqual([]);
    expect(report.units.map(outcome => outcome.result)).toEqual([
      { rowCounts: { cards: 2 } },
      { batches: 3 },
      { packages: 17 },
    ]);
    expect(report.units.every(outcome => outcome.status === 'completed' && outcome.error == null)).toBe(true);
  });

  test('a failed unit does not roll back earlier units or block later units', async () => {
    const order: string[] = [];
    const durableStore = { fingerprint: 'activated-pg' };
    const outcomes: string[] = [];
    const report = await runSearchActivationUnits([
      unit('postgres', async () => {
        durableStore.fingerprint = 'new-pg';
        return { activated: true };
      }, order),
      unit('d1', async () => {
        throw new Error('远程搜索库暂时不可用');
      }, order),
      unit('local', async () => ({ uploaded: 17 }), order),
    ], {
      onOutcome: outcome => {
        outcomes.push(`${outcome.key}:${outcome.status}`);
      },
    });

    expect(order).toEqual(['postgres:start', 'postgres:end', 'd1:start', 'd1:end', 'local:start', 'local:end']);
    expect(outcomes).toEqual(['postgres:completed', 'd1:failed', 'local:completed']);
    expect(report.completed).toEqual(['postgres', 'local']);
    expect(report.failed).toEqual(['d1']);
    expect(report.units[0]).toMatchObject({ status: 'completed', result: { activated: true }, error: null });
    expect(report.units[1]).toMatchObject({
      status: 'failed',
      result: {},
      error:  '远程搜索库暂时不可用',
    });
    expect(report.units[2]).toMatchObject({ status: 'completed', result: { uploaded: 17 }, error: null });
    expect(durableStore.fingerprint).toBe('new-pg');
  });

  test('rejects duplicate storage units before running any activation', async () => {
    const order: string[] = [];
    await expect(runSearchActivationUnits([
      unit('postgres', async () => ({}), order),
      unit('postgres', async () => ({}), order),
    ])).rejects.toThrow('重复的激活单元');
    expect(order).toEqual([]);
  });

  test('an interrupting unit error aborts the remaining units', async () => {
    const order: string[] = [];
    const interrupted = new Error('paused');
    await expect(runSearchActivationUnits([
      unit('postgres', async () => ({}), order),
      unit('d1', async () => {
        throw interrupted;
      }, order),
      unit('local', async () => ({}), order),
    ], {
      interrupt: error => error === interrupted ? error as Error : null,
    })).rejects.toBe(interrupted);
    expect(order).toEqual(['postgres:start', 'postgres:end', 'd1:start', 'd1:end']);
  });
});
