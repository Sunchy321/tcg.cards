import { groupBy } from 'lodash-es';

/** Keeps BabelCDB's original dataset and row key alongside its identity fields. */
export interface BabelRecord {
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
  records:  BabelRecord[];
  evidence: CidEvidence[];
}

/** Carries a candidate card identity and each record supporting it. */
interface Card {
  cardId:   string;
  cid:      number | null;
  records:  BabelRecord[];
  aliases:  BabelRecord[];
  evidence: CidEvidence[];
}

const tiamiteCorrection = {
  source:         'babelcdb',
  dataset:        'release-betb.cdb',
  sourceRecordId: '89913287',
  field:          'datas.id',
  expectedValue:  '89913287',
  correctedValue: '89813287',
  evidence:       ['https://www.ygocdb.com/card/89813287', 'https://www.card-museum.com/?pid=192676849'],
};

/** Returns the approved correction only for its original BabelCDB row. */
function isTiamite(record: BabelRecord) {
  return record.dataset === tiamiteCorrection.dataset && record.sourceRecordId === tiamiteCorrection.sourceRecordId;
}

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
export function projectIdentities(input: BabelRecord[], evidence: CidEvidence[]) {
  const records = input.filter(record => !record.prerelease);
  const correctionRecord = records.find(isTiamite);
  const correctionApplies = correctionRecord?.alias === null;
  const byCode = new Map(Object.entries(groupBy(records, record => correctionApplies && isTiamite(record)
    ? tiamiteCorrection.correctedValue
    : record.code)));
  const evidenceByCode = new Map(Object.entries(groupBy(evidence, japaneseCode)));
  const conflicts: Conflict[] = [];
  const blocked = new Set<string>();
  const mainCodesByCid = new Map<number, string[]>();
  const cards = new Map<string, Card>();
  const codes = [...byCode.keys()].sort();

  /** Collects records and CID evidence for a review item. */
  function report(reason: string, codes: string[], records: BabelRecord[]) {
    const evidence = [...new Set(codes)].flatMap(code => evidenceByCode.get(code) ?? []);
    conflicts.push({ reason, codes, cids: distinctCids(evidence), records, evidence });
  }

  if (correctionRecord && !correctionApplies) {
    blocked.add(correctionRecord.code);
    report('correction-target-changed', [correctionRecord.code], [correctionRecord]);
  }

  for (const code of codes) {
    const sources = byCode.get(code)!;
    const aliases = new Set(sources.map(record => record.alias));

    // A corrected code may not take over an independently observed BabelCDB record.
    if (aliases.size > 1 || new Set(sources.map(record => record.sourceRecordId)).size > 1) {
      blocked.add(code);
      report('babel-code-collision', [code], sources);
    }

    const cids = distinctCids(evidenceByCode.get(code) ?? []);

    if (cids.length > 1) {
      blocked.add(code);
      report('code-multiple-cids', [code], sources);
    }

    if (aliases.has(null)) {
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

    if (!blocked.has(code) && sources[0]!.alias === null) {
      const evidence = evidenceByCode.get(code) ?? [];
      cards.set(code, { cardId: code, cid: evidence[0]?.cid ?? null, records: sources, aliases: [], evidence: [...evidence] });
    }
  }

  for (const code of codes) {
    const sources = byCode.get(code)!;
    const alias = sources[0]!.alias;

    if (alias === null || blocked.has(code)) {
      continue;
    }

    const target = correctionApplies && alias === tiamiteCorrection.expectedValue ? tiamiteCorrection.correctedValue : alias;

    if (target !== alias && byCode.has(alias)) {
      report('alias-target-ambiguous', [code, alias, target], sources);
      continue;
    }

    const card = cards.get(target);
    const evidence = evidenceByCode.get(code) ?? [];
    const cid = evidence[0]?.cid;

    if (!card) {
      report('alias-target-unresolved', [code, target], sources);
    } else if (cid === undefined || card.cid === null || card.cid !== cid) {
      report(cid !== undefined && card.cid !== null ? 'alias-cid-conflict' : 'alias-cid-unverified', [code, target], sources);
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
    corrections: correctionApplies ? [tiamiteCorrection] : [],
    cards:       [...cards.values()],
    conflicts,
  };
}
