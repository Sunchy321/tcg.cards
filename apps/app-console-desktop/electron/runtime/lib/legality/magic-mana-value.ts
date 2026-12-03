import { specificManaSymbols } from '@tcg-cards/model/magic/schema/basic';

type Part = { manaValue: number | null, cost: string | null, text: string };

const specificSymbols = new Set<string>(specificManaSymbols.filter(symbol => symbol !== 'D' && symbol !== 'L'));
const variableSymbols = new Set(['X', 'Y', 'Z']);
const halfSymbols = new Set(['H1', 'HW', 'HR']);

/** Values mana symbols outside the stack, where variable symbols contribute zero. */
function valueOfManaCost(cost: string | null): number | null {
  if (!cost) {
    return 0;
  }
  if (!/^(?:\{[^{}]+\})+$/.test(cost)) {
    return null;
  }
  let value = 0;
  for (const [, symbol] of cost.matchAll(/\{([^{}]+)\}/g)) {
    if (symbol == null || variableSymbols.has(symbol)) {
      continue;
    }
    if (/^\d+$/.test(symbol)) {
      value += Number(symbol);
    } else if (halfSymbols.has(symbol)) {
      value += 0.5;
    } else if (symbol === 'INF') {
      return Infinity;
    } else if (specificSymbols.has(symbol)) {
      value += symbol.startsWith('2/') ? 2 : 1;
    } else {
      return null;
    }
  }
  return value;
}

/** Finds the highest value across faces and alternate characteristics of the same card. */
export function maxCharacteristicManaValue(cardManaValue: number, parts: Part[]): number | null {
  let highest = parts.length <= 1 ? cardManaValue : 0;
  for (const part of parts) {
    const value = part.manaValue ?? valueOfManaCost(part.cost);
    // Prototype's alternate cost appears in Oracle text instead of a separate part.
    const prototype = /^Prototype ((?:\{[^{}]+\})+)/m.exec(part.text)?.[1];
    const alternate = prototype == null ? 0 : valueOfManaCost(prototype);
    if (value == null || alternate == null) {
      return null;
    }
    highest = Math.max(highest, value, alternate);
  }
  return highest;
}
