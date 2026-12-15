export const statusPalette = {
  red:         { ink: '#AD3043', darkInk: '#FF9AA8', tint: '#FBE8EC', darkTint: '#632F3E' },
  orange:      { ink: '#A34409', darkInk: '#FFAD74', tint: '#FFEBDD', darkTint: '#653C24' },
  amber:       { ink: '#895304', darkInk: '#F1C777', tint: '#FEF1D7', darkTint: '#60451C' },
  yellow:      { ink: '#756200', darkInk: '#FFEA66', tint: '#FFF9C9', darkTint: '#594F19' },
  green:       { ink: '#008539', darkInk: '#78DEB0', tint: '#E1F5EC', darkTint: '#205349' },
  blue:        { ink: '#215FA9', darkInk: '#94C6FF', tint: '#E7F0FD', darkTint: '#244975' },
  violet:      { ink: '#6845AD', darkInk: '#CCB5FF', tint: '#F0E9FC', darkTint: '#503875' },
  chartreuse:  { ink: '#536900', darkInk: '#DBF75B', tint: '#F0F6D5', darkTint: '#414F1C' },
  gray:        { ink: '#536176', darkInk: '#BEC9D9', tint: '#EAEFF5', darkTint: '#3D4A5E' },
  lakeBlue:    { ink: '#00718A', darkInk: '#70D9F2', tint: '#E4F4F8', darkTint: '#195068' },
  neutralGray: { ink: '#59585E', darkInk: '#B9B8BF', tint: '#EFEFF1', darkTint: '#464650' },
} as const;

export const statusTones = {
  'banned':              'red',
  'banned-as-commander': 'red',
  'banned-as-companion': 'red',
  'banned-in-bo1':       'red',
  'banned-in-card-pool': 'red',
  'banned-in-deck':      'red',
  'suspended':           'red',
  'nerf':                'red',
  'bugged':              'red',
  'restricted':          'amber',
  'minor':               'amber',
  'tweak':               'amber',
  'rework':              'amber',
  'legal':               'green',
  'buff':                'green',
  'bugfix':              'green',
  'game-changer':        'blue',
  'derived':             'blue',
  'revert':              'blue',
  'text-fix':            'blue',
  'text-adjust':         'blue',
  'score':               'violet',
  'extend':              'violet',
  'cosmetic':            'chartreuse',
  'unavailable':         'gray',
  'unknown':             'gray',
  'format_birth':        'lakeBlue',
  'format_death':        'neutralGray',
} as const satisfies Record<string, keyof typeof statusPalette>;

export const statusSolidInk = 'light-dark(#fff, #111827)';

// Preserve the red family for narrower prohibitions without merging adjacent bands.
const chartShades: Record<string, number> = {
  'banned-in-bo1':       44,
  'banned-as-commander': 68,
  'banned-as-companion': 52,
  'suspended':           36,
};

const copyLimitTones = ['red', 'orange', 'yellow', 'green'] as const;

/** Ascending interpolation stops for a format's score colors. */
export type ScoreScale = readonly { points: number, tone: keyof typeof statusPalette }[];

const scoreStops = [
  { points: 1, tone: 'green' },
  { points: 5, tone: 'amber' },
  { points: 10, tone: 'red' },
] as const;

/** Resolves the score gradient between the configured palette colors. */
function scorePalette(score: number, scale: ScoreScale = scoreStops) {
  const index = scale.findIndex(stop => stop.points >= score);
  if (index < 0) {
    return statusPalette[scale.at(-1)?.tone ?? 'red'];
  }
  const end = scale[index]!;
  if (index === 0 || end.points === score) {
    return statusPalette[end.tone];
  }
  const start = scale[index - 1]!;
  const weight = 100 * (score - start.points) / (end.points - start.points);
  const from = statusPalette[start.tone];
  const to = statusPalette[end.tone];
  return {
    ink:      `color-mix(in srgb, ${from.ink}, ${to.ink} ${weight}%)`,
    darkInk:  `color-mix(in srgb, ${from.darkInk}, ${to.darkInk} ${weight}%)`,
    tint:     `color-mix(in srgb, ${from.tint}, ${to.tint} ${weight}%)`,
    darkTint: `color-mix(in srgb, ${from.darkTint}, ${to.darkTint} ${weight}%)`,
  };
}

/** Supplies the same themed ink and background tint to status icons and their surrounding UI. */
export function statusColors(status: string, score?: number | null, copyLimit?: 0 | 1 | 2 | 3, scale?: ScoreScale) {
  const key = Object.hasOwn(statusTones, status) ? status as keyof typeof statusTones : 'unknown';
  const tone = copyLimit !== undefined
    ? copyLimitTones[copyLimit]
    : statusTones[key];
  const colors = copyLimit === undefined && status === 'score' && score != null && Number.isFinite(score)
    ? scorePalette(score, scale)
    : statusPalette[tone];
  return {
    ink:  `light-dark(${colors.ink}, ${colors.darkInk})`,
    tint: `light-dark(${colors.tint}, ${colors.darkTint})`,
  };
}

/** Resolves a named palette ink for both color schemes. */
export function statusInk(tone: keyof typeof statusPalette) {
  const { ink, darkInk } = statusPalette[tone];
  return `light-dark(${ink}, ${darkInk})`;
}

/** Supplies the same swatch to a legality chart's areas and legend. */
export function statusChartColor(status: string) {
  const weight = chartShades[status];
  const { ink, tint } = statusColors(status);
  if (!weight) {
    return ink;
  }

  return `color-mix(in srgb, ${ink} ${weight}%, ${tint})`;
}
