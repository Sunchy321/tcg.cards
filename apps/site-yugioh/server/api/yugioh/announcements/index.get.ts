import { listPublished } from '../../../utils/announcements';
import { getCardDb } from '../../../utils/card-db';

export default defineEventHandler(async () => {
  const rows = await listPublished(getCardDb());
  return rows.map(row => ({ ...row, sourceLabel: 'KONAMI' }));
});
