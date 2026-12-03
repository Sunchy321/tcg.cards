import { tagProjectKind } from '@tcg-cards/model/hearthstone/schema/tag';
import type { TagLocalization, TagProjectTargetType } from '@tcg-cards/model/hearthstone/schema/tag';

/** Resolves copy for consumers of the language-neutral tag profile. */
export function getDefaultTagCopy(localization: TagLocalization, rawName: string | null) {
  return {
    name:        localization.en?.name ?? rawName,
    description: localization.en?.description ?? null,
  };
}

/** Derives the target of a configured tag projection. */
export function getTagProjectTargetType(kind: string | null): TagProjectTargetType | null {
  if (kind === 'assign_localized_text') {
    return 'entity_localization';
  }

  if (kind === 'emit_relation') {
    return 'entity_relation';
  }

  if (kind == null || kind === 'none') {
    return null;
  }

  return tagProjectKind.safeParse(kind).success ? 'entity' : null;
}
