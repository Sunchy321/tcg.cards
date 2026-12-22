import type { R2Bucket } from '@cloudflare/workers-types';
import type { createServerAuth } from '@tcg-cards/auth';

import type { SearchD1Env } from './search-d1';

type Auth = ReturnType<typeof createServerAuth>;

export type HonoEnv = {
  Bindings: SearchD1Env & {
    R2_DATA:         R2Bucket;
    R2_ASSET:        R2Bucket;
    R2_DATA_BUCKET:  string;
    R2_ASSET_BUCKET: string;
  };
  Variables: {
    user:    Auth['$Infer']['Session']['user'] | null;
    session: Auth['$Infer']['Session']['session'] | null;
  };
};
