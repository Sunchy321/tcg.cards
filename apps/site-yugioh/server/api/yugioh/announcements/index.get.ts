import { sourceLabel } from '@tcg-cards/model/yugioh/schema/format';
import { listPublished } from '../../../utils/announcements';
import { getCardDb } from '../../../utils/card-db';

export default defineEventHandler(async () => {
  const rows = await listPublished(getCardDb());
  return rows.map(row => ({ ...row, sourceLabel: sourceLabel(row.source) }));
});
