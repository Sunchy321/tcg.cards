import { restriction } from '@tcg-cards/model/yugioh/schema/announcement';
import type { AnnouncementFormConfig } from './announcement-form-yaml';

export const ocgForm: AnnouncementFormConfig = {
  types:        ['card_change'],
  statusByType: { card_change: { statuses: [...restriction.options, 'score'], default: null } },
  fields:       { versionFields: false, prevVersion: false, platformDates: false, deltaGlow: false, ocg: true },
};
