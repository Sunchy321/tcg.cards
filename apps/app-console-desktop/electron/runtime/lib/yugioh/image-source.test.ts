import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

import { buildYugiohImageR2Key, downloadYugiohImage, parseYugiohImageMetadata, writeYugiohImageAsset } from './image-source';

/** Creates a validated provider image whose filename omits the card password's leading zeroes. */
async function verifiedImage(background: string) {
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background } }).webp().toBuffer();
  const md5 = createHash('md5').update(bytes).digest('hex');
  const { records: [record] } = parseYugiohImageMetadata(`812345.webp:${bytes.length},1000,${md5}`);
  return await downloadYugiohImage(record!, async () => new Response(Uint8Array.from(bytes)));
}

test('the Simplified Chinese image key preserves the full eight-digit password', () => {
  expect(buildYugiohImageR2Key('00812345')).toBe('yugioh/card/image/zhs/00812345.webp');
});

test('changed artwork replaces one password file and identical bytes do not rewrite it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'yugioh-card-image-'));
  try {
    const original = await verifiedImage('#228855');
    const replacement = await verifiedImage('#992255');
    const imageDirectory = join(directory, 'card', 'image', 'zhs');
    const path = join(imageDirectory, '00812345.webp');

    expect(await writeYugiohImageAsset(directory, '00812345', original)).toEqual({ status: 'written', path });
    expect(await writeYugiohImageAsset(directory, '00812345', original)).toEqual({ status: 'skipped', path });
    expect(await writeYugiohImageAsset(directory, '00812345', replacement)).toEqual({ status: 'written', path });
    expect(await readdir(imageDirectory)).toEqual(['00812345.webp']);
    expect(createHash('sha256').update(await readFile(path)).digest('hex')).toBe(replacement.sha256);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
