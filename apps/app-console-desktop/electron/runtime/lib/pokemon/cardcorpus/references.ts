import { cards as cardsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/card';
import { sets as setsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/set';

import { readBlobs } from './repository';
import { parseErrorReason } from './staging';
import type { CommitTree } from './repository';
import type { Manifest } from './manifest';
import type { ImportControl } from './types';

/** Shared read counters accumulated while resolving fixed-commit card references. */
export interface ReferenceReadStats {
  fileCount: number;
  byteCount: number;
  parseMs:   number;
}

/** Read-only lookup of catalog, set and card identifiers declared by the same fixed commit. */
export interface CardReferenceChecker {
  checkCard(setId: string, cardId: string): Promise<string | null>;
  checkSet(setId: string): Promise<string | null>;
  checkCatalog(catalogId: string): string | null;
}

interface CatalogReferenceIndex {
  setIds:       Set<string>;
  cardIdsBySet: Map<string, Set<string>>;
}

/** Creates a lazy same-commit card reference checker shared across one source group. */
export function createCardReferenceChecker(options: {
  repoPath:  string;
  tree:      CommitTree;
  manifest:  Manifest;
  control:   ImportControl;
  stats:     ReferenceReadStats;
  tableName: string;
}): CardReferenceChecker {
  const { repoPath, tree, manifest, control, stats, tableName } = options;
  const declaredCatalogs = new Set((manifest.catalogs ?? []).map(catalog => catalog.id));
  const cache = new Map<string, Promise<CatalogReferenceIndex>>();

  const loadCatalogIndex = async (catalogId: string): Promise<CatalogReferenceIndex> => {
    if (declaredCatalogs.size === 0) {
      throw new Error('CardCorpus 清单缺少系列目录声明。');
    }
    const setsPath = `v1/sets/${catalogId}.json`;
    const cardsPath = `v1/cards/${catalogId}.json`;
    const entries = [
      { path: setsPath, file: tree.byPath.get(setsPath), label: '系列目录文件', parse: setsModel.parse },
      { path: cardsPath, file: tree.byPath.get(cardsPath), label: '卡牌目录文件', parse: cardsModel.parse },
    ];
    for (const entry of entries) {
      if (!entry.file) {
        throw new Error(`CardCorpus 仓库缺少${entry.label} ${entry.path}。`);
      }
    }

    const readStarted = performance.now();
    const blobs = await readBlobs(repoPath, entries.map(entry => entry.file!.objectId));
    stats.parseMs += Math.max(0, performance.now() - readStarted);

    const parsed: unknown[] = [];
    for (const entry of entries) {
      const blob = blobs.get(entry.file!.objectId);
      if (!blob) {
        throw new Error(`无法读取 CardCorpus ${entry.label} ${entry.path}。`);
      }
      stats.fileCount++;
      stats.byteCount += blob.length;

      const parseStarted = performance.now();
      let raw: unknown;
      try {
        raw = JSON.parse(blob.toString('utf8'));
      } catch {
        throw new Error(`CardCorpus ${entry.label} ${entry.path} 无法解析。`);
      }
      try {
        parsed.push(entry.parse(raw));
      } catch (error) {
        throw new Error(`CardCorpus ${entry.label} ${entry.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
      }
      stats.parseMs += Math.max(0, performance.now() - parseStarted);
      await control.checkpoint({ phase: 'parse', tableName, file: entry.path });
    }

    const listing = parsed[0] as ReturnType<typeof setsModel.parse>;
    const cardList = parsed[1] as ReturnType<typeof cardsModel.parse>;
    const cardIdsBySet = new Map<string, Set<string>>();
    for (const card of cardList.cards) {
      let ids = cardIdsBySet.get(card.set);
      if (!ids) {
        ids = new Set();
        cardIdsBySet.set(card.set, ids);
      }
      ids.add(card.id);
    }
    return { setIds: new Set(listing.sets.map(summary => summary.id)), cardIdsBySet };
  };

  const indexFor = (catalogId: string): Promise<CatalogReferenceIndex> => {
    let pending = cache.get(catalogId);
    if (!pending) {
      pending = loadCatalogIndex(catalogId);
      cache.set(catalogId, pending);
    }
    return pending;
  };

  return {
    async checkCard(setId: string, cardId: string): Promise<string | null> {
      const catalogId = setId.split('/')[0] ?? '';
      if (!catalogId || !declaredCatalogs.has(catalogId)) {
        return `引用的系列目录 ${catalogId} 不在清单中。`;
      }
      const index = await indexFor(catalogId);
      if (!index.setIds.has(setId)) {
        return `引用的系列 ${setId} 不在系列目录中。`;
      }
      if (!index.cardIdsBySet.get(setId)?.has(cardId)) {
        return `引用的卡牌 ${cardId} 不在系列 ${setId} 中。`;
      }
      return null;
    },
    async checkSet(setId: string): Promise<string | null> {
      const catalogId = setId.split('/')[0] ?? '';
      if (!catalogId || !declaredCatalogs.has(catalogId)) {
        return `引用的系列目录 ${catalogId} 不在清单中。`;
      }
      const index = await indexFor(catalogId);
      if (!index.setIds.has(setId)) {
        return `引用的系列 ${setId} 不在系列目录中。`;
      }
      return null;
    },
    checkCatalog(catalogId: string): string | null {
      if (!catalogId || !declaredCatalogs.has(catalogId)) {
        return `引用的系列目录 ${catalogId} 不在清单中。`;
      }
      return null;
    },
  };
}
