import { describe, expect, test } from 'bun:test';
import { tmpdir } from 'node:os';

import { readAvailableBytes } from './disk';
import {
  createDownloadProgressToken,
  parseDownloadProgressToken,
} from './download-progress';
import {
  buildDownloadDiskStatus,
  defaultDownloadSettings,
  isDownloadSpaceSufficient,
  resolveDownloadSettings,
} from './settings';

describe('Pokémon card image download settings and disk facts', () => {
  test('defaults to six concurrent requests and a five GiB reserve', () => {
    expect(resolveDownloadSettings(null)).toEqual({
      concurrency:  6,
      reserveBytes: 5 * 1024 * 1024 * 1024,
      timeoutMs:    30_000,
      maxRetries:   3,
    });
    expect(resolveDownloadSettings({
      concurrency:  10,
      reserveBytes: 2048,
      timeoutMs:    defaultDownloadSettings.timeoutMs,
      maxRetries:   defaultDownloadSettings.maxRetries,
    })).toMatchObject({ concurrency: 10, reserveBytes: 2048 });
  });

  test('marks the volume below reserve and estimates preflight sufficiency', () => {
    expect(buildDownloadDiskStatus(500, 1000)).toEqual({
      availableBytes: 500,
      reserveBytes:   1000,
      belowReserve:   true,
    });
    expect(buildDownloadDiskStatus(2000, 1000).belowReserve).toBe(false);
    expect(buildDownloadDiskStatus(null, 1000)).toMatchObject({
      availableBytes: null,
      belowReserve:   false,
    });
    expect(isDownloadSpaceSufficient(10_000, 1000, 8000)).toBe(true);
    expect(isDownloadSpaceSufficient(10_000, 1000, 9001)).toBe(false);
    expect(isDownloadSpaceSufficient(null, 1000, 9000)).toBeNull();
  });

  test('reads positive free space for an existing directory volume', async () => {
    const available = await readAvailableBytes(tmpdir());
    expect(available).not.toBeNull();
    expect(available!).toBeGreaterThan(0);
  });

  test('round-trips durable progress counters and rejects malformed tokens', () => {
    const token = createDownloadProgressToken({
      targetCount:              4,
      noSourceTargetCount:      1,
      sourcedTargetCount:       3,
      notDownloadedTargetCount: 2,
      uniqueSourceCount:        3,
      existingSourceCount:      0,
      downloadSourceCount:      3,
      estimatedBytes:           1024,
    }, 3);
    expect(parseDownloadProgressToken(token)).toEqual(token);
    expect(parseDownloadProgressToken({ ...token, pauseReason: 'disk_reserve' })?.pauseReason)
      .toBe('disk_reserve');
    expect(parseDownloadProgressToken({ ...token, processed: -1 })).toBeNull();
    expect(parseDownloadProgressToken({ ...token, version: 2 })).toBeNull();
    expect(parseDownloadProgressToken(null)).toBeNull();
  });
});
