/** Calendar sources and local days for the supported physical pools. */
export const releaseRegions = {
  ja: { field: 'release_ja', label: '日本', zone: 'Asia/Tokyo', formats: ['ocg'] },
  cn: { field: 'release_cn', label: '简中', zone: 'Asia/Shanghai', formats: ['ocg-sc'] },
  ae: { field: 'release_ae', label: '亚洲英文', zone: 'Asia/Singapore', formats: ['ocg-ae'] },
  ko: { field: 'release_ko', label: '韩国', zone: 'Asia/Seoul', formats: ['ocg-kr'] },
  en: { field: 'release_en', label: '北美 TCG', zone: 'America/New_York', formats: ['tcg-advanced', 'tcg-traditional', 'tcg-genesys'] },
} as const;

/** Calendar keys supported by the regional release rules. */
export type ReleaseRegion = keyof typeof releaseRegions;

export const regions = Object.keys(releaseRegions) as ReleaseRegion[];

/** Field identifier shared by saved conditions and local calendar comparisons. */
export function releaseField(region: ReleaseRegion) {
  return 'card.' + releaseRegions[region].field;
}
