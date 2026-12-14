import { groupBy } from 'lodash-es';

/** Keeps each card database's original dataset and row key alongside its identity fields. */
export interface CdbRecord {
  source:         'ygopro' | 'babelcdb';
  dataset:        string;
  sourceRecordId: string;
  code:           string;
  alias:          string | null;
  prerelease:     boolean;
}

/** Links a card code to a CID reported by another dataset. */
export interface CidEvidence {
  source:         'ygocdb' | 'ygoprodeck';
  dataset:        string;
  sourceRecordId: string;
  code:           string;
  cid:            number;
}

/** Describes an unresolved identity with the records needed to review it. */
interface Conflict {
  reason:   string;
  codes:    string[];
  cids:     number[];
  records:  CdbRecord[];
  evidence: CidEvidence[];
}

/** Carries a candidate card identity and each record supporting it. */
interface Card {
  cardId:   string;
  cid:      number | null;
  records:  CdbRecord[];
  aliases:  CdbRecord[];
  evidence: CidEvidence[];
}

// This Normal Monster has a simulator code and an official CID but no printed password.
export const normalBlackLusterSoldier = { code: '05405695', alias: '05405694', cid: 19092 };

// These YGOPRO aliases share a rules name but have their own reviewed Konami identities.
// Keep the original alias in the source evidence and require the exact code, target and CID.
const separateCards = new Map<string, { alias: string, cid: number }>([
  ['00295517', { alias: '22702055', cid: 5387 }],
  ['02819435', { alias: '22702055', cid: 12970 }],
  ['03294539', { alias: '80321197', cid: 22546 }],
  [normalBlackLusterSoldier.code, normalBlackLusterSoldier],
  ['06218704', { alias: '13331639', cid: 19172 }],
  ['13857930', { alias: '17732278', cid: 7441 }],
  ['19832229', { alias: '01295111', cid: 23873 }],
  ['26534688', { alias: '22702055', cid: 15293 }],
  ['27927359', { alias: '76812113', cid: 6187 }],
  ['28306253', { alias: '30243636', cid: 21440 }],
  ['30933452', { alias: '67712104', cid: 24018 }],
  ['34103656', { alias: '22702055', cid: 10279 }],
  ['54415063', { alias: '76812113', cid: 6188 }],
  ['59128241', { alias: '41463181', cid: 23859 }],
  ['68679595', { alias: '56840427', cid: 16421 }],
  ['73819701', { alias: '68468459', cid: 22127 }],
  ['74335036', { alias: '24094653', cid: 11504 }],
  ['75402014', { alias: '56840427', cid: 16000 }],
  ['78734254', { alias: '17955766', cid: 7174 }],
  ['80316585', { alias: '76812113', cid: 5239 }],
  ['82616239', { alias: '85066822', cid: 21623 }],
  ['91932350', { alias: '76812113', cid: 6186 }],
]);

/** Deduplicates and sorts CIDs from the supplied evidence. */
function distinctCids(evidence: CidEvidence[]) {
  return [...new Set(evidence.map(item => item.cid))].sort((left, right) => left - right);
}

/** Groups the two swapped TCG passwords under their Japanese codes while retaining the original evidence. */
function japaneseCode({ code, cid }: CidEvidence) {
  // Artmage Academic Arcane Arts Acropolis and Theorealize use opposite passwords in Japan.
  if (cid === 21465 && code === '48739627') {
    return '74733322';
  }

  if (cid === 21466 && code === '74733322') {
    return '48739627';
  }

  return code;
}

/** Resolves candidate card identities and holds ambiguous records for review. */
export function projectIdentities(input: CdbRecord[], evidence: CidEvidence[]) {
  const records = input.filter(record => !record.prerelease);
  const byCode = new Map(Object.entries(groupBy(records, record => record.code)));
  const evidenceByCode = new Map(Object.entries(groupBy(evidence, japaneseCode)));
  const conflicts: Conflict[] = [];
  const blocked = new Set<string>();
  const mainCodes = new Set<string>();
  const mainCodesByCid = new Map<number, string[]>();
  const cards = new Map<string, Card>();
  const codes = [...byCode.keys()].sort();

  /** Collects records and CID evidence for a review item. */
  function report(reason: string, codes: string[], records: CdbRecord[]) {
    const evidence = [...new Set(codes)].flatMap(code => evidenceByCode.get(code) ?? []);
    conflicts.push({ reason, codes, cids: distinctCids(evidence), records, evidence });
  }

  for (const code of codes) {
    const sources = byCode.get(code)!;
    const aliases = new Set(sources.map(record => record.alias));

    // A Skill and an ordinary card must never silently share an identity.
    if (new Set(sources.map(record => record.source)).size > 1 || aliases.size > 1 || new Set(sources.map(record => record.sourceRecordId)).size > 1) {
      blocked.add(code);
      report('card-code-collision', [code], sources);
    }

    const cids = distinctCids(evidenceByCode.get(code) ?? []);

    if (cids.length > 1) {
      blocked.add(code);
      report('code-multiple-cids', [code], sources);
    }

    const record = sources[0]!;
    const reviewed = record.source === 'ygopro' ? separateCards.get(code) : undefined;
    if (aliases.has(null) || (reviewed && reviewed.alias === record.alias && cids.length === 1 && reviewed.cid === cids[0])) {
      mainCodes.add(code);
      for (const cid of cids) {
        const codes = mainCodesByCid.get(cid) ?? [];
        codes.push(code);
        mainCodesByCid.set(cid, codes);
      }
    }
  }

  for (const codes of mainCodesByCid.values()) {
    if (codes.length > 1) {
      codes.forEach(code => blocked.add(code));
      report('cid-multiple-main-codes', codes, codes.flatMap(code => byCode.get(code)!));
    }
  }

  for (const code of codes) {
    const sources = byCode.get(code)!;

    if (!blocked.has(code) && mainCodes.has(code)) {
      const evidence = evidenceByCode.get(code) ?? [];
      cards.set(code, { cardId: code, cid: evidence[0]?.cid ?? null, records: sources, aliases: [], evidence: [...evidence] });
    }
  }

  for (const code of codes) {
    const sources = byCode.get(code)!;
    const alias = sources[0]!.alias;

    if (alias === null || mainCodes.has(code) || blocked.has(code)) {
      continue;
    }

    const card = cards.get(alias);
    const evidence = evidenceByCode.get(code) ?? [];
    const cid = evidence[0]?.cid;

    if (!card) {
      report('alias-target-unresolved', [code, alias], sources);
    } else if (cid === undefined || card.cid === null || card.cid !== cid) {
      report(cid !== undefined && card.cid !== null ? 'alias-cid-conflict' : 'alias-cid-unverified', [code, alias], sources);
    } else {
      card.aliases.push(...sources);
      card.evidence.push(...evidence);
    }
  }

  return {
    summary: {
      cards:                 cards.size,
      cardsWithCid:          [...cards.values()].filter(card => card.cid !== null).length,
      mappedAliasRecords:    [...cards.values()].reduce((count, card) => count + card.aliases.length, 0),
      conflicts:             conflicts.length,
      prereleaseRowsSkipped: input.length - records.length,
    },
    cards: [...cards.values()],
    conflicts,
  };
}
