import type {
  CapabilityGap,
  CoveragePlan,
  DatasetDescriptor,
  LogicalQuery,
  QueryRequest,
  ResolvedCommand,
  SearchAdapter,
} from '#search/logical';
import { planCoverage } from '#search/logical';
import { QueryError } from '#search/command/error';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { Locale } from '@tcg-cards/model/pokemon/schema/basic';
import { essentialCardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import type { EssentialCardSearchItem, EssentialNormalResult } from '@tcg-cards/model/pokemon/schema/search';

import { getPokemonSearchDataset } from '../accelerated-adapter';
import type { SearchOption } from '../action';
import { PokemonD1SnapshotMismatch, searchPokemonSnapshot } from '../d1/adapter';
import { findPokemonD1Gap, pokemonD1Descriptor } from '../d1/query';

/** Falls back to the original PostgreSQL essential reader when the local package cannot answer. */
export type OriginalReader = (
  request: QueryRequest,
  options: SearchOption,
) => Promise<EssentialNormalResult>;

/** Commands whose matching depends on the active localization record. */
const localizationCommands = new Set([
  'raw',
  'name',
  'text',
  'attack',
  'ability',
  'rule',
  'evolves-from',
]);

/** Reports whether a subtree contains any localization-dependent leaf. */
function containsLocalization(query: LogicalQuery): boolean {
  if (query.kind === 'leaf') {
    return localizationCommands.has(query.command.commandId);
  }
  if (query.kind === 'not') {
    return containsLocalization(query.expr);
  }
  return query.exprs.some(containsLocalization);
}

/** Reports whether a lang leaf refers only to the attached locale. */
function refersToAttachedLocale(command: ResolvedCommand, attached: Locale): boolean {
  if (command.commandId !== 'lang' || typeof command.value !== 'string') {
    return false;
  }
  if (command.operator !== ':' && command.operator !== '=') {
    return false;
  }
  if (/[,|&]/.test(command.value)) {
    return false;
  }
  return command.value === attached && pokemonLocale.safeParse(command.value).success;
}

/** Verifies localization leaves are scoped by a positive attached-locale language condition. */
function scopeAllowed(
  query: LogicalQuery,
  attached: Locale,
  guarded: boolean,
): boolean {
  if (query.kind === 'leaf') {
    const { command } = query;
    if (command.commandId === 'lang') {
      return refersToAttachedLocale(command, attached);
    }
    if (localizationCommands.has(command.commandId)) {
      return guarded;
    }
    return true;
  }
  if (query.kind === 'not') {
    return !containsLocalization(query.expr) && scopeAllowed(query.expr, attached, guarded);
  }
  if (query.kind === 'and') {
    const hasGuard = query.exprs.some(child =>
      child.kind === 'leaf'
      && child.command.commandId === 'lang'
      && !child.command.qualifier.includes('!')
      && refersToAttachedLocale(child.command, attached));
    return query.exprs.every(child => scopeAllowed(child, attached, guarded || hasGuard));
  }
  return query.exprs.every(child => scopeAllowed(child, attached, guarded));
}

/** Returns a capability gap when localization matching needs languages outside the delta. */
export function pokemonLocalLanguageScopeGap(
  filter: LogicalQuery | null,
  attached: Locale,
): CapabilityGap | null {
  if (filter == null || scopeAllowed(filter, attached, false)) {
    return null;
  }
  return {
    kind:   'text-semantics',
    field:  'locale',
    detail: 'Local packages can only answer localization queries scoped to their attached locale.',
  };
}

/** Executes language-scoped essential queries over one attached base+locale package pair. */
export class PokemonLocalEssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  constructor(
    private readonly attachedLocale: Locale,
    private readonly original: OriginalReader,
    private readonly options: { expectedReleaseHash?: string | null } = {},
  ) {}

  descriptor(): DatasetDescriptor {
    return pokemonD1Descriptor();
  }

  plan(request: QueryRequest): CoveragePlan {
    const dataset = getPokemonSearchDataset();
    if (dataset == null || dataset.ready === false || dataset.dataVersion === '') {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The local search dataset is not ready.' }],
      };
    }
    const expectedReleaseHash = this.options.expectedReleaseHash ?? null;
    if (expectedReleaseHash != null
      && dataset.releaseHash != null
      && dataset.releaseHash !== expectedReleaseHash) {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The local search release hash does not match.' }],
      };
    }
    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }
    const gap = findPokemonD1Gap(request, {});
    if (gap != null) {
      return { type: 'original', reason: [gap] };
    }
    const scopeGap = pokemonLocalLanguageScopeGap(request.filter, this.attachedLocale);
    if (scopeGap != null) {
      return { type: 'original', reason: [scopeGap] };
    }
    return { type: 'exact' };
  }

  async execute(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    const dataset = getPokemonSearchDataset();
    if (options.d1 == null
      || dataset == null
      || options.lang !== this.attachedLocale
      || this.plan(request).type !== 'exact') {
      return this.original(request, options);
    }
    try {
      const page = await searchPokemonSnapshot({
        binding:     options.d1,
        request,
        options,
        expectation: {
          dataVersion:        dataset.dataVersion,
          requireReleaseHash: false,
        },
        compile: { localTextSchema: 'search_locale' },
      });
      if (page == null) {
        return this.original(request, options);
      }
      // A missing attached localization would need language fallbacks outside this delta.
      if (page.items.some(item => item.locale == null)) {
        return this.original(request, options);
      }
      const expectedReleaseHash = this.options.expectedReleaseHash ?? null;
      const current = getPokemonSearchDataset();
      if (current == null
        || current.dataVersion !== dataset.dataVersion
        || (expectedReleaseHash != null
          && current.releaseHash != null
          && current.releaseHash !== expectedReleaseHash)) {
        return this.original(request, options);
      }
      const shape = () => page.items.flatMap(item => item.print == null
        ? []
        : [essentialCardSearchItem.parse(item) as EssentialCardSearchItem]);
      const rows = options.timing == null
        ? shape()
        : options.timing.measureSync('essential-result-shaping', shape);
      return {
        result:    rows,
        total:     page.total,
        page:      options.page,
        totalPage: Math.ceil(page.total / options.pageSize),
        elapsed:   page.elapsed,
        ambit:     page.landing,
      };
    } catch (error) {
      if (error instanceof QueryError) {
        throw error;
      }
      if (!(error instanceof PokemonD1SnapshotMismatch)) {
        console.warn('[search:local] Pokémon local search unavailable; using PostgreSQL.', error);
      }
      return this.original(request, options);
    }
  }
}
