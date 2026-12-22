import { expect, test } from 'bun:test';

import {
  createPokemonProjectionProgress,
  pokemonProjectionPhases,
  type PokemonProjectionProgress,
} from '../../shared/pokemon-projection-progress';

test('reports each projection phase independently and completes in order', async () => {
  const snapshots: PokemonProjectionProgress[] = [];
  const progress = createPokemonProjectionProgress(snapshot => {
    snapshots.push(snapshot);
  });

  progress.report('read', 10, 16);
  progress.report('read', 16, 16);
  progress.report('compute', 0, 6);
  progress.report('compute', 6, 6);
  progress.report('compare', 20, 20);
  progress.report('write', 0, 0);
  progress.report('save', 0, 1);
  progress.report('save', 1, 1);
  await progress.flush();

  expect(snapshots[0]).toEqual({
    done:     0,
    total:    5,
    segments: [{ name: pokemonProjectionPhases.read, done: 10, total: 16 }],
  });
  expect(snapshots.at(-1)).toEqual({
    done:     5,
    total:    5,
    segments: [
      { name: pokemonProjectionPhases.read, done: 16, total: 16 },
      { name: pokemonProjectionPhases.compute, done: 6, total: 6 },
      { name: pokemonProjectionPhases.compare, done: 20, total: 20 },
      { name: pokemonProjectionPhases.write, done: 0, total: 0 },
      { name: pokemonProjectionPhases.save, done: 1, total: 1 },
    ],
  });
});

test('throttles intermediate updates for large phases', async () => {
  const snapshots: PokemonProjectionProgress[] = [];
  const progress = createPokemonProjectionProgress(snapshot => {
    snapshots.push(snapshot);
  });

  for (let done = 0; done <= 1000; done += 10) {
    progress.report('write', done, 1000);
  }
  await progress.flush();

  expect(snapshots.length).toBeLessThanOrEqual(102);
  expect(snapshots.at(-1)?.segments).toEqual([
    { name: pokemonProjectionPhases.write, done: 1000, total: 1000 },
  ]);
});
