import { createServerAuth } from '@tcg-cards/auth';

import { db } from '@tcg-cards/db/db';
import { accounts, apikeys, sessions, users, verifications } from '@tcg-cards/db/schema/remote/auth';

export const auth = createServerAuth({
  database: db,
  schema:   {
    users,
    accounts,
    sessions,
    verifications,
    apikeys,
  },
});
