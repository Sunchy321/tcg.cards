import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { SetLocalization, SetLocalizationNames } from '@tcg-cards/model/hearthstone/schema/set';

/** Client locale slots in the order used by DbfLocValue. */
export const hearthstoneClientLocales = {
  enUS: 'en', deDE: 'de', esES: 'es', esMX: 'mx', frFR: 'fr', itIT: 'it', jaJP: 'ja',
  koKR: 'ko', plPL: 'pl', ptBR: 'pt', ruRU: 'ru', thTH: 'th', zhCN: 'zhs', zhTW: 'zht',
};

const defaultAssembly = '/Applications/Hearthstone/Hearthstone.app/Contents/Resources/Data/Managed/Assembly-CSharp.dll';
const execFileAsync = promisify(execFile);

/** Parses each tab-separated client string without its optional translator note. */
export function parseHearthstoneStrings(content: string) {
  const strings = new Map<string, string>();
  for (const row of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const [key, value] = row.split('\t', 2);
    if (key && value?.trim()) {
      strings.set(key, value.trim());
    }
  }
  return strings;
}

/** Reads tag-to-string-key mappings from one decompiled GameStrings dictionary. */
function readSetKeyMap(gameStrings: string, name: string) {
  const start = gameStrings.indexOf(`${name} = new Map<TAG_CARD_SET, string>`);
  const end = gameStrings.indexOf('};', start);
  if (start < 0 || end < 0) {
    throw new Error(`Cannot locate ${name} in GameStrings.`);
  }
  return new Map([...gameStrings.slice(start, end).matchAll(/TAG_CARD_SET\.([A-Z0-9_]+),\s*"([^"]+)"/g)]
    .map(match => [match[1]!, match[2]!]));
}

/** Resolves localized set names and search labels by the client's numeric set identity. */
export async function readHearthstoneSetNames(
  strings: ReadonlyMap<string, ReadonlyMap<string, string>>,
  assembly = process.env.HEARTHSTONE_ASSEMBLY ?? defaultAssembly,
) {
  const command = process.env.ILSPYCMD ?? 'ilspycmd';
  const options = { encoding: 'utf8' as const, maxBuffer: 8 * 1024 * 1024 };
  const [{ stdout: tags }, { stdout: gameStrings }] = await Promise.all([
    execFileAsync(command, ['-t', 'TAG_CARD_SET', assembly], options),
    execFileAsync(command, ['-t', 'GameStrings', assembly], options),
  ]);
  const full = readSetKeyMap(gameStrings, 's_cardSetNames');
  const short = readSetKeyMap(gameStrings, 's_cardSetNamesShortened');
  const initials = readSetKeyMap(gameStrings, 's_cardSetNamesInitials');
  const mini = readSetKeyMap(gameStrings, 's_miniSetNames');

  return [...tags.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(\d+)\s*,?\s*$/gm)].flatMap(match => {
    const name = match[1]!;
    const key = full.get(name);
    if (!key) {
      return [];
    }
    const localization: SetLocalization = {};
    for (const [locale, table] of strings) {
      const title = table.get(key);
      if (!title) {
        continue;
      }
      const names: SetLocalizationNames = { full: title };
      for (const [field, keys] of [['short', short], ['initials', initials], ['mini', mini]] as const) {
        const label = table.get(keys.get(name) ?? '');
        if (label) {
          names[field] = label;
        }
      }
      localization[locale] = names;
    }
    return [{ name, dbfId: Number(match[2]), localization }];
  });
}
