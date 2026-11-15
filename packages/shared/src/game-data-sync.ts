import type { PublishStream } from '@tcg-cards/model/game-data-sync';

/** Builds one deterministic string key from a publish stream identity. */
export function publishStreamKey(stream: PublishStream): string {
  return `${stream.game}:${stream.target}:${stream.publishType}`;
}
