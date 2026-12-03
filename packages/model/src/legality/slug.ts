import { z } from 'zod';

/** A stable URL-friendly name used to identify one legality rule. */
export const ruleSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '规则标识只能包含小写字母、数字和连字符');
