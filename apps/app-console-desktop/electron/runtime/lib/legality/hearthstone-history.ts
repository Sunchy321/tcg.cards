/** One imported Hearthstone patch with a known effective date. */
export type HearthstonePatchOption = {
  buildNumber: number;
  releaseDate: string | null;
};

/** Selects the latest patch with entity data at a format's termination date. */
export function selectHearthstoneTerminalPatch(
  deathdate: string,
  patches: HearthstonePatchOption[],
): HearthstonePatchOption | null {
  const candidates = patches.filter(patch => patch.releaseDate != null && patch.releaseDate <= deathdate);
  return candidates.sort((left, right) => right.releaseDate!.localeCompare(left.releaseDate!) || right.buildNumber - left.buildNumber)[0] ?? null;
}
