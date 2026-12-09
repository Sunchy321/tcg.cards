/** Card text and names independently attributable to their Chinese sources. */
interface ChineseTranslations {
  official: {
    name:                 string;
    typesText?:           string | null;
    description?:         string | null;
    pendulumDescription?: string | null;
  } | null;
  nwbbs: string | null;
  cnocg: string | null;
  md:    string | null;
}

/** Preserves each Chinese translation as a separate localization. */
export function projectChineseLocalizations({ official, nwbbs, cnocg, md }: ChineseTranslations) {
  const locale = 'zhs' as const;

  return [
    ...(official ? [{ locale, source: '', ...official }] : []),
    ...(nwbbs ? [{ locale, source: 'nwbbs', name: nwbbs }] : []),
    ...(cnocg ? [{ locale, source: 'cnocg', name: cnocg }] : []),
    ...(md ? [{ locale, source: 'md', name: md }] : []),
  ];
}
