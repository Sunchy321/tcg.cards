import { statfs } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Reads free bytes on the volume containing one path, walking to its nearest existing ancestor. */
export async function readAvailableBytes(path: string): Promise<number | null> {
  let current = path;
  for (;;) {
    try {
      const stats = await statfs(current);
      const available = Number(stats.bavail) * Number(stats.bsize);
      return Number.isFinite(available) && available >= 0 ? Math.floor(available) : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return null;
      const parent = dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}
