import type { auth } from '../lib/auth';
import type { YugiohSearchD1Database } from '../search/d1/types';

/** Carries authenticated request state and the optional Yu-Gi-Oh! D1 search binding. */
export type HonoEnv = {
  Variables: {
    searchD1?: YugiohSearchD1Database;
    user:      typeof auth.$Infer.Session.user | null;
    session:   typeof auth.$Infer.Session.session | null;
  };
};
