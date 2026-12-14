const paths: Readonly<Record<string, string>> = {
  '0': 'M3 0C1.5 0 .8 1.2 .8 4s.7 4 2.2 4 2.2-1.2 2.2-4S4.5 0 3 0Z',
  '1': 'M1.3 1.6 3.2 0v8M1.4 8h3.7',
  '2': 'M.9 2A2.1 2.1 0 0 1 5.1 2c0 1.1-.8 2-1.6 2.8L.9 8h4.3',
  '3': 'M1 .8A2.6 2.6 0 0 1 3 0c1.2 0 2 .7 2 1.9 0 1.3-.9 2.1-2.3 2.1H2m.7 0c1.5 0 2.5.7 2.5 2s-.9 2-2.2 2c-1 0-1.7-.3-2.2-.9',
  '4': 'M4.3 8V0L.6 5.3h4.9',
  '5': 'M5 0H1.3l-.4 3.8a3.3 3.3 0 0 1 2-.6c1.4 0 2.3.9 2.3 2.4S4.3 8 2.9 8c-.9 0-1.6-.3-2.1-.8',
  '6': 'M4.9 .7A2.3 2.3 0 0 0 3.2 0C1.5 0 .8 1.6 .8 4.7S1.5 8 3 8c1.3 0 2.2-1 2.2-2.4S4.3 3.3 3 3.3c-.9 0-1.6 .4-2.1 1.2',
  '7': 'M.8 0h4.4L2 8',
  '8': 'M3 4c-1.2 0-2-.8-2-2s.8-2 2-2 2 .8 2 2-.8 2-2 2Zm0 0C1.6 4 .8 4.8.8 6S1.6 8 3 8s2.2-.8 2.2-2S4.4 4 3 4Z',
  '9': 'M1.1 7.3a2.3 2.3 0 0 0 1.7.7c1.7 0 2.4-1.6 2.4-4.7C5.2 1.2 4.5 0 3 0 1.7 0 .8 1 .8 2.4S1.7 4.7 3 4.7c.9 0 1.6-.4 2.1-1.2',
  '-': 'M1 4h4',
  '.': 'M3 7.7V8',
};

export const statusDigitStroke = 1.55;

const yugiohCopyLimits: ReadonlyMap<string, 0 | 1 | 2 | 3> = new Map([
  ['banned', 0],
  ['restricted', 1],
  ['semi-restricted', 2],
  ['legal', 3],
]);
export { yugiohCopyLimits };

/** Keeps status icons and entry backgrounds on the same copy limit. */
export function statusCopyLimit(game: string | undefined, status: string) {
  return game === 'yugioh' ? yugiohCopyLimits.get(status) : undefined;
}

/** Centers fixed numeral outlines inside a 24-unit status circle. */
export function statusDigitLayout(value: string, bottomCap = false) {
  // A decimal point needs less horizontal space than a numeral.
  let cursor = 0;
  const digits = [...value].map(digit => {
    const x = digit === '.' ? cursor - 2 : cursor;
    cursor += digit === '.' ? 3 : 7;
    return { path: paths[digit], x };
  });
  const width = Math.max(0, cursor - 1);
  const scaleX = value.length === 1 ? 1.4 : Math.min(1, 15 / Math.max(width, 1));
  const scaleY = Math.max(0.75, scaleX);
  const centerY = bottomCap && value.length === 1 ? 10.8 : 12;
  return {
    transform: `translate(${12 - width * scaleX / 2} ${centerY - 4 * scaleY}) scale(${scaleX} ${scaleY})`,
    digits,
  };
}
