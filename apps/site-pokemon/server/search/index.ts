import { ss } from '#search/server/model';

import { model } from '@tcg-cards/model/pokemon/search';

import * as actions from './action';
import * as commands from './command-list';
import { CardSearchView } from './schema';

export const search = ss
  .from(model)
  .table([CardSearchView])
  .command(commands)
  .action(actions);
