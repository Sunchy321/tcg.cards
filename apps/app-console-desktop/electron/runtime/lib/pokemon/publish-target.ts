import { ORPCError } from '@orpc/server';

import { findPublishTargetByName, readPublishTargets } from '../../runtime-config';

/** Complete remote destination required by the Pokémon domain publisher. */
export interface PokemonPublishTarget {
  game:              string;
  kind:              'account' | 'direct';
  target:            string;
  targetFingerprint: string;
  connectionString:  string;
}

/** Optional target field normalized into a non-empty string or null. */
function trimToNull(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Resolves the only configured target when a caller did not name one. */
function singleTargetName(): string | null {
  const names = readPublishTargets()
    .map(target => trimToNull(target.name))
    .filter((name): name is string => name != null);
  return names.length === 1 ? names[0]! : null;
}

/** Complete Pokémon publish target returned only when every injected field is valid. */
export function getPokemonPublishTarget(targetName?: string) {
  const target = findPublishTargetByName(targetName ?? singleTargetName());
  const name = trimToNull(target?.name);
  const targetFingerprint = trimToNull(target?.targetFingerprint);
  const connectionString = trimToNull(target?.connectionString);

  if (target == null || name == null || targetFingerprint == null || connectionString == null) {
    return null;
  }

  return {
    game:   'pokemon',
    kind:   target.kind,
    target: name,
    targetFingerprint,
    connectionString,
  } satisfies PokemonPublishTarget;
}

/** Configured Pokémon target returned or one safe configuration error raised. */
export function requirePokemonPublishTarget(targetName?: string, expectedFingerprint?: string) {
  const target = getPokemonPublishTarget(targetName);

  if (target && expectedFingerprint && target.targetFingerprint !== expectedFingerprint) {
    throw new ORPCError('BAD_REQUEST', { message: '发布目标已变更，请重新选择后再发布。' });
  }

  if (target != null) {
    return target;
  }

  throw new ORPCError('INTERNAL_SERVER_ERROR', {
    message: '发布目标不可用，请检查连接或重新登录后再发布。',
  });
}
