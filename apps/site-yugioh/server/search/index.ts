import { ss } from '#search/server/model';

import { model } from '#model/yugioh/search';

import * as commands from './command-list';
import * as actions from './action';

import { CardSearchView } from './schema';

export const search = ss
  .from(model)
  .table([CardSearchView])
  .command(commands)
  .action(actions);
