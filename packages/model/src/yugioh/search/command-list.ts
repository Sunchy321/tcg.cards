import { c } from './command';

export const raw = c
  .none
  .regex(true)
  .logical({
    expansion: ['localization.name'],
  })
  .done();

export const name = c
  .text
  .alt('n')
  .logical({
    expansion: ['localization.name'],
  })
  .done();

export const text = c
  .text
  .alt('x')
  .logical({
    expansion: ['localization.text', 'localization.pendulum_text'],
  })
  .done();

export const pendulumText = c
  .text
  .id('pendulum-text')
  .alt('px')
  .logical({
    expansion: ['localization.pendulum_text'],
  })
  .done();

export const lang = c
  .simple
  .alt('l')
  .logical({
    expansion: ['localization.locale'],
  })
  .done();

export const type = c
  .simpleSet
  .alt('t')
  .logical({
    expansion: ['typeMain', 'typeSub'],
  })
  .done();

export const attribute = c
  .simple
  .alt('attr')
  .logical({
    expansion: ['attribute'],
  })
  .done();

export const race = c
  .simple
  .logical({
    expansion: ['race'],
  })
  .done();

export const level = c
  .number
  .alt('lv')
  .logical({
    expansion: ['level'],
  })
  .done();

export const rank = c
  .number
  .alt('rk')
  .logical({
    expansion: ['level'],
  })
  .done();

export const link = c
  .number
  .alt('lk')
  .logical({
    expansion: ['level'],
  })
  .done();

export const scale = c
  .number
  .alt('pendulum-scale')
  .logical({
    expansion: ['level'],
  })
  .done();

export const linkArrow = c
  .number
  .id('link-arrow')
  .alt(['arrow', 'la'])
  .logical({
    valueClass:          'set',
    collectionSemantics: 'contains-all-or-equals',
    expansion:           ['defense'],
  })
  .done();

export const attack = c
  .number
  .alt(['atk', 'a'])
  .logical({
    expansion: ['attack'],
  })
  .done();

export const defense = c
  .number
  .alt(['def', 'd'])
  .logical({
    expansion: ['defense'],
  })
  .done();

export const code = c
  .simple
  .logical({
    expansion: ['cardId'],
  })
  .done();

export const password = c
  .simple
  .logical({
    expansion: ['password'],
  })
  .done();

export const cid = c
  .simple
  .logical({
    expansion: ['cid'],
  })
  .done();

export const format = c
  .simple
  .alt('f')
  .logical({
    expansion: ['legalities'],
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
