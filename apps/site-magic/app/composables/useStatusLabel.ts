/** Resolves Magic status tooltips for formats and announcements. */
export function useStatusLabel() {
  const { t, te } = useI18n();

  /** Formats scores and lifecycle events using their dedicated translations. */
  return function statusLabel(status?: string | null, score?: number | null) {
    if (status === 'score' && score != null) {
      return t('magic.legality.score', { n: score });
    }
    if (status === 'format_birth' || status === 'format_death') {
      return t(`magic.announcement.types.${status}`);
    }

    const key = `magic.changeStatus.${status}`;
    return te(key) ? t(key) : t('magic.changeStatus.unknown');
  };
}
