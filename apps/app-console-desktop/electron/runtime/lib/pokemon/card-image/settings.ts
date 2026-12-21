import type {
  DownloadDiskStatus,
  DownloadSettings,
} from '@tcg-cards/model/pokemon/card-image';

/** Maximum concurrency accepted by the download settings card. */
export const maxDownloadConcurrency = 16;

/** Default concurrency, retry and reserve settings used before one row is saved. */
export const defaultDownloadSettings: DownloadSettings = {
  concurrency:  6,
  reserveBytes: 5 * 1024 * 1024 * 1024,
  timeoutMs:    30_000,
  maxRetries:   3,
};

/** Resolves a persisted settings row against the defaults. */
export function resolveDownloadSettings(
  row: Partial<DownloadSettings> | null | undefined,
): DownloadSettings {
  const concurrency = row?.concurrency;
  const reserveBytes = row?.reserveBytes;
  const timeoutMs = row?.timeoutMs;
  const maxRetries = row?.maxRetries;
  return {
    concurrency: Number.isSafeInteger(concurrency) && (concurrency as number) >= 1
      ? concurrency as number
      : defaultDownloadSettings.concurrency,
    reserveBytes: Number.isSafeInteger(reserveBytes) && (reserveBytes as number) >= 0
      ? reserveBytes as number
      : defaultDownloadSettings.reserveBytes,
    timeoutMs: Number.isSafeInteger(timeoutMs) && (timeoutMs as number) > 0
      ? timeoutMs as number
      : defaultDownloadSettings.timeoutMs,
    maxRetries: Number.isSafeInteger(maxRetries) && (maxRetries as number) >= 0
      ? maxRetries as number
      : defaultDownloadSettings.maxRetries,
  };
}

/** Builds target-volume disk status from a nullable free-space reading. */
export function buildDownloadDiskStatus(
  availableBytes: number | null,
  reserveBytes: number,
): DownloadDiskStatus {
  return {
    availableBytes,
    reserveBytes,
    belowReserve: availableBytes != null && availableBytes <= reserveBytes,
  };
}

/** Reports whether the target volume keeps the reserve after the estimated download. */
export function isDownloadSpaceSufficient(
  availableBytes: number | null,
  reserveBytes: number,
  estimatedBytes: number,
): boolean | null {
  if (availableBytes == null) return null;
  return availableBytes - reserveBytes >= estimatedBytes;
}
