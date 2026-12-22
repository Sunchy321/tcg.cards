import { s } from '#search/index';

import * as commands from './command-list';

export const model = s
  .id('pokemon')
  .logicalScope(['same-record'])
  .command(commands)
  .done();
