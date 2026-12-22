import { ClientModel } from '#search/client/model';
import type { CommonClientCommandOption } from '#search/client/command';

import * as commands from './command-list';

export const explain = new ClientModel(commands as unknown as Record<string, CommonClientCommandOption>);
