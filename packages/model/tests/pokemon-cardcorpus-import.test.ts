import { describe, expect, test } from 'bun:test';

import {
  cardCorpusDiagnosticLabel,
  cardCorpusImportCatalog,
  cardCorpusImportCatalogEntry,
  cardCorpusImportGroups,
  cardCorpusImportTableNames,
} from '../src/pokemon/cardcorpus-import';

describe('CardCorpus import catalog', () => {
  test('exposes the six groups and 18 selectable items with maintainer-facing labels', () => {
    expect(cardCorpusImportGroups.map(group => ({
      key:   group.key,
      label: group.label,
      items: group.items.map(item => ({ table: item.table, label: item.label })),
    }))).toEqual([
      {
        key:   'cards',
        label: '卡牌资料',
        items: [
          { table: 'sets', label: '系列' },
          { table: 'cards', label: '卡牌' },
          { table: 'texts', label: '印刷文本' },
        ],
      },
      {
        key:   'relations',
        label: '卡牌关系',
        items: [
          { table: 'plays', label: '重印分组' },
          { table: 'play_members', label: '重印成员' },
          { table: 'paintings', label: '插画' },
          { table: 'painting_members', label: '插画成员' },
          { table: 'counterparts', label: '跨语言对应' },
        ],
      },
      {
        key:   'pokemon',
        label: '宝可梦与人物',
        items: [
          { table: 'species', label: '物种' },
          { table: 'families', label: '进化家族' },
          { table: 'artists', label: '画师' },
          { table: 'characters', label: '人物' },
        ],
      },
      {
        key:   'releases',
        label: '发行资料',
        items: [
          { table: 'distributions', label: '发行渠道' },
          { table: 'distribution_series', label: '发行渠道系列' },
        ],
      },
      {
        key:   'external',
        label: '外部关联',
        items: [
          { table: 'external_ids', label: '外部编号' },
          { table: 'marketplaces', label: '交易平台' },
          { table: 'moved', label: '地址变更' },
        ],
      },
      {
        key:   'base',
        label: '基础资料',
        items: [
          { table: 'metadata', label: '数据集信息' },
        ],
      },
    ]);
    expect(cardCorpusImportTableNames).toHaveLength(18);
    expect(new Set(cardCorpusImportTableNames).size).toBe(18);
    expect(cardCorpusImportCatalog).toHaveLength(18);
    expect(cardCorpusImportCatalog.every(entry => entry.groupLabel.length > 0)).toBe(true);
    expect(cardCorpusImportCatalogEntry('play_members')).toMatchObject({
      label:      '重印成员',
      groupLabel: '卡牌关系',
    });
    expect(cardCorpusImportCatalogEntry('missing')).toBeUndefined();
  });

  test('maps diagnostic types to business labels without exposing raw identifiers', () => {
    expect(cardCorpusDiagnosticLabel('broken_reference')).toBe('引用无效');
    expect(cardCorpusDiagnosticLabel('count_mismatch')).toBe('数量不一致');
    expect(cardCorpusDiagnosticLabel('unexpected')).toBe('其他提示');
  });
});
