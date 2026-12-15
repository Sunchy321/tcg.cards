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

export { ambit } from '#search/index';
