import { c as creator } from '#search/index';

import * as builtin from '#search/command/builtin';

const c = creator.use({ ...builtin });

export const raw = c
  .none
  .regex(true)
  .logical({
    expansion: ['localization.name'],
  })
  .done();

export const name = c
  .text
  .logical({
    expansion: ['localization.name'],
  })
  .done();

export const text = c
  .text
  .logical({
    expansion: ['localization.text'],
  })
  .done();

export const lang = c
  .simple
  .alt('l')
  .logical({
    expansion: ['localization.locale', 'print.lang'],
  })
  .done();

export const order = c
  .simple
  .logical({
    valueClass:          'sort',
    nullSemantics:       'not-applicable',
    textSemantics:       'not-applicable',
    collectionSemantics: 'not-applicable',
    witness:             [],
  })
  .done();

export { ambit } from '#search/index';
