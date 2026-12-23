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

export const ruby = c
  .text
  .logical({
    expansion: ['localization.rubyName'],
  })
  .done();

export const text = c
  .text
  .logical({
    expansion: ['localization.text'],
  })
  .done();

export const attack = c
  .text
  .alt('atk')
  .logical({
    expansion: ['localization.attacks.name'],
  })
  .done();

export const attackCost = c
  .all
  .id('attack-cost')
  .alt('ac')
  .logical({
    valueClass:          'custom',
    nullSemantics:       'sql-unknown',
    textSemantics:       'not-applicable',
    collectionSemantics: 'not-applicable',
    expansion:           ['card.attacks.cost'],
  })
  .done();

export const attackDamage = c
  .all
  .op([':', '~:', '=', '<', '<=', '>', '>='])
  .regex(true)
  .id('attack-damage')
  .alt('ad')
  .logical({
    valueClass:          'custom',
    nullSemantics:       'sql-unknown',
    textSemantics:       'not-applicable',
    collectionSemantics: 'not-applicable',
    expansion:           ['card.attacks.damage'],
  })
  .done();

export const ability = c
  .text
  .alt('ab')
  .logical({
    expansion: ['localization.abilities.name'],
  })
  .done();

export const rule = c
  .text
  .logical({
    expansion: ['localization.rules'],
  })
  .done();

export const evolvesFrom = c
  .text
  .id('evolves-from')
  .alt('evolves')
  .logical({
    expansion: ['localization.evolvesFrom'],
  })
  .done();

export const kind = c
  .simple
  .alt('k')
  .logical({
    expansion: ['card.kind'],
  })
  .done();

export const type = c
  .text
  .alt('t')
  .logical({
    valueClass:          'set',
    nullSemantics:       'sql-unknown',
    textSemantics:       'handler-defined',
    collectionSemantics: 'contains-all-or-equals',
    expansion:           ['card.types'],
  })
  .done();

export const subtype = c
  .simple
  .alt('sub')
  .logical({
    expansion: ['card.subtype'],
  })
  .done();

export const marker = c
  .simpleSet
  .alt('mark')
  .logical({
    expansion: ['card.markers'],
  })
  .done();

export const stage = c
  .simple
  .logical({
    expansion: ['card.stage'],
  })
  .done();

export const level = c
  .number
  .alt('lv')
  .logical({
    expansion: ['card.level'],
  })
  .done();

export const hp = c
  .number
  .logical({
    expansion: ['card.hp'],
  })
  .done();

export const retreat = c
  .all
  .id('retreat')
  .logical({
    valueClass:          'custom',
    nullSemantics:       'handler-defined',
    textSemantics:       'not-applicable',
    collectionSemantics: 'not-applicable',
    expansion:           ['card.retreat'],
  })
  .done();

export const weakness = c
  .all
  .id('weakness')
  .logical({
    valueClass:          'custom',
    nullSemantics:       'handler-defined',
    textSemantics:       'not-applicable',
    collectionSemantics: 'handler-defined',
    expansion:           ['card.weakness'],
  })
  .done();

export const resistance = c
  .all
  .id('resistance')
  .logical({
    valueClass:          'custom',
    nullSemantics:       'handler-defined',
    textSemantics:       'not-applicable',
    collectionSemantics: 'handler-defined',
    expansion:           ['card.resistance'],
  })
  .done();

export const set = c
  .simple
  .alt('s')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.set'],
  })
  .done();

export const number = c
  .simple
  .alt('num')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.number'],
  })
  .done();

export const rarity = c
  .simple
  .alt('r')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.rarity'],
  })
  .done();

export const regulationMark = c
  .simple
  .id('regulation-mark')
  .alt('reg')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.regulationMark'],
  })
  .done();

export const stamp = c
  .simple
  .logical({
    witness:   ['same-print'],
    expansion: ['print.stamp'],
  })
  .done();

export const edition = c
  .simple
  .logical({
    witness:   ['same-print'],
    expansion: ['print.edition'],
  })
  .done();

export const artist = c
  .simple
  .alt('a')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.artists'],
  })
  .done();

export const releaseDate = c
  .all
  .id('release-date')
  .alt('date')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.releaseDate'],
  })
  .done();

export const pieceFormat = c
  .simple
  .id('piece-format')
  .alt('pieces')
  .logical({
    witness:   ['same-print'],
    expansion: ['print.pieceFormat'],
  })
  .done();

export const species = c
  .text
  .regex(true)
  .logical({
    witness:   ['same-print'],
    expansion: ['print.species'],
  })
  .done();

export const form = c
  .simple
  .logical({
    witness:   ['same-print'],
    expansion: ['print.species.forms'],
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
