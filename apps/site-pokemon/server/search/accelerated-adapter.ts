import { and, eq, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { createDb } from '@tcg-cards/db';
import { costTokensSql } from '@tcg-cards/db/search-cost';
import {
  SearchCard,
  SearchCardAttack,
  SearchCardCandidatePrint,
  SearchCardLocalization,
  SearchCardLocalizationMove,
  SearchCardLocalizationText,
  SearchCardModifier,
} from '#schema/remote/pokemon';
import { SearchPublicationMetadata } from '#schema/shared/search-publication';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  essentialCardSearchItem,
  type EssentialCardSearchItem,
  type EssentialNormalResult,
  type NormalResult,
} from '@tcg-cards/model/pokemon/schema/search';
import { parsePokemonOrderValue } from '@tcg-cards/model/pokemon/search/order';

import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { QueryError } from '#search/command/error';
import { describeLogicalCommand } from '#search/command/semantics';
import type { CommandArgType } from '#search/command/types';
import type { CoveragePlan, DatasetDescriptor, QueryRequest, SearchAdapter } from '#search/logical';
import { planCoverage } from '#search/logical';
import { AcceleratedSearchFallbackError } from '#search/server/adapter';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { CommonServerCommand } from '#search/server/command';
import { ServerCommand } from '#search/server/command';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';
import type { SearchTimingRecorder } from '#search/server/timing';
import { compileQueryRequest } from '#search/server/translate';

import { getPokemonDb } from '../utils/pokemon-db';
import type { SearchOption } from './action';
import * as commands from './command-list';
import { localeRankCase, loadSearchItems } from './items';
import type { CardSearchView } from './schema';

/** Database client type accepted by the projection reader. */
type SearchDb = ReturnType<typeof createDb>;

/** Readiness identity captured from the shared publication metadata row. */
export type PokemonSearchDataset = {
  dataVersion:   string;
  pgFingerprint: string | null;
  releaseHash:   string | null;
  ready?:        boolean;
};

/** One projected card and display localization returned by the accelerated query. */
type ProjectedItem = {
  cardId:   string;
  ambit:    string;
  locale:   string | null;
  name:     string | null;
  rubyName: string | null;
  kind:     string;
  subtype:  string | null;
  markers:  string[];
  stage:    string | null;
  level:    number | null;
  hp:       number | null;
  types:    string[];
  retreat:  number | null;
  print: {
    set:            string;
    setCode:        string | null;
    setName:        string | null;
    number:         string;
    lang:           string;
    rarity:         string | null;
    regulationMark: string | null;
    stamp:          string | null;
    edition:        string | null;
    releaseDate:    string | null;
    pieceFormat:    string | null;
    image: {
      key:    string | null;
      width:  number | null;
      height: number | null;
    };
  } | null;
};

/** One page of projected essential rows and its total under an ambit ceiling. */
type ProjectedPage = {
  total: number;
  items: ProjectedItem[];
};

/** Search-table view over the normalized projection tables used by command compilation. */
type ProjectionSearchTable = typeof CardSearchView & {
  printLangs:          SQL;
  localizationLocales: SQL;
};

const newline = sql.raw(`E'\\n'`);

let activeDataset: PokemonSearchDataset | null = null;

/** Replaces the active publication identity without mutating the captured object. */
export function setPokemonSearchDataset(dataset: PokemonSearchDataset | null): void {
  activeDataset = dataset == null
    ? null
    : {
      dataVersion:   dataset.dataVersion,
      pgFingerprint: dataset.pgFingerprint,
      releaseHash:   dataset.releaseHash,
      ready:         dataset.ready ?? true,
    };
}

/** Returns the currently active publication identity. */
export function getPokemonSearchDataset(): PokemonSearchDataset | null {
  return activeDataset == null ? null : { ...activeDataset };
}

/** Reports whether the active projection can answer exact searches. */
function datasetReady(): boolean {
  return activeDataset != null
    && activeDataset.ready !== false
    && activeDataset.dataVersion !== '';
}

/** Loads the active Pokémon search publication metadata from PostgreSQL. */
export async function refreshPokemonSearchDataset(database: SearchDb = getPokemonDb()): Promise<void> {
  try {
    const [publication] = await database.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    if (publication == null
      || !publication.ready
      || publication.dataVersion === ''
      || publication.pgFingerprint === ''
      || publication.schemaVersion !== LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon) {
      activeDataset = null;
      return;
    }

    setPokemonSearchDataset({
      dataVersion:   publication.dataVersion,
      pgFingerprint: publication.pgFingerprint,
      releaseHash:   publication.releaseHash ?? null,
      ready:         true,
    });
  } catch (error) {
    const cause = error as { code?: string, cause?: { code?: string } };
    if (cause.code === '42P01' || cause.cause?.code === '42P01') {
      activeDataset = null;
      return;
    }
    throw error;
  }
}

/** Builds the per-localization searchable wording expression from projected text rows. */
function localizationTextSql(): SQL {
  const effect = alias(SearchCardLocalizationText, 'effect_text');
  const ability = alias(SearchCardLocalizationMove, 'ability_move_text');
  const attack = alias(SearchCardLocalizationMove, 'attack_move_text');
  const rule = alias(SearchCardLocalizationText, 'rule_text');

  const effectText = sql`(
    select array_to_string(array(
      select ${effect.text}
      from ${SearchCardLocalizationText} as ${effect}
      where ${effect.cardId} = ${SearchCardLocalization.cardId}
        and ${effect.locale} = ${SearchCardLocalization.locale}
        and ${effect.kind} = 'effect'
      order by ${effect.position}
    ), ${newline})
  )`;
  const abilityText = sql`(
    select string_agg(coalesce(${ability.text}, ''), ${newline} order by ${ability.position})
    from ${SearchCardLocalizationMove} as ${ability}
    where ${ability.cardId} = ${SearchCardLocalization.cardId}
      and ${ability.locale} = ${SearchCardLocalization.locale}
      and ${ability.kind} = 'ability'
  )`;
  const attackText = sql`(
    select string_agg(coalesce(${attack.text}, ''), ${newline} order by ${attack.position})
    from ${SearchCardLocalizationMove} as ${attack}
    where ${attack.cardId} = ${SearchCardLocalization.cardId}
      and ${attack.locale} = ${SearchCardLocalization.locale}
      and ${attack.kind} = 'attack'
  )`;
  const rulesText = sql`(
    select string_agg(coalesce(${rule.text}, ''), ${newline} order by ${rule.position})
    from ${SearchCardLocalizationText} as ${rule}
    where ${rule.cardId} = ${SearchCardLocalization.cardId}
      and ${rule.locale} = ${SearchCardLocalization.locale}
      and ${rule.kind} = 'rule'
  )`;

  return sql`nullif(concat_ws(
    ${newline},
    nullif(${effectText}, ''),
    nullif(${abilityText}, ''),
    nullif(${attackText}, ''),
    ${rulesText}
  ), '')`;
}

/** Builds the aggregated localized ability-name expression from projected moves. */
function abilityNamesSql(): SQL {
  const move = alias(SearchCardLocalizationMove, 'ability_name_move');
  return sql`(
    select string_agg(coalesce(${move.name}, ''), ${newline} order by ${move.position})
    from ${SearchCardLocalizationMove} as ${move}
    where ${move.cardId} = ${SearchCardLocalization.cardId}
      and ${move.locale} = ${SearchCardLocalization.locale}
      and ${move.kind} = 'ability'
  )`;
}

/** Builds the aggregated localized rule-text expression from projected text rows. */
function rulesTextSql(): SQL {
  const rule = alias(SearchCardLocalizationText, 'rules_text');
  return sql`(
    select string_agg(coalesce(${rule.text}, ''), ${newline} order by ${rule.position})
    from ${SearchCardLocalizationText} as ${rule}
    where ${rule.cardId} = ${SearchCardLocalization.cardId}
      and ${rule.locale} = ${SearchCardLocalization.locale}
      and ${rule.kind} = 'rule'
  )`;
}

/** Builds the current attack name from the localization move aligned with the attack row. */
function attackNameSql(): SQL {
  const move = alias(SearchCardLocalizationMove, 'attack_name_move');
  return sql`(
    select ${move.name}
    from ${SearchCardLocalizationMove} as ${move}
    where ${move.cardId} = ${SearchCard.cardId}
      and ${move.locale} = ${SearchCardLocalization.locale}
      and ${move.kind} = 'attack'
      and ${move.position} = ${SearchCardAttack.position}
    limit 1
  )`;
}

/** Builds the aggregate attack names across all active localizations for negation. */
function allAttackNamesSql(): SQL {
  const move = alias(SearchCardLocalizationMove, 'all_attack_move');
  const localization = alias(SearchCardLocalization, 'all_attack_localization');
  return sql`coalesce((
    select string_agg(${move.name}, ${newline} order by ${localization.locale}, ${move.position})
    from ${SearchCardLocalizationMove} as ${move}
    join ${SearchCardLocalization} as ${localization}
      on ${localization.cardId} = ${move.cardId}
      and ${localization.locale} = ${move.locale}
      and ${localization.deletedAt} is null
    where ${move.cardId} = ${SearchCard.cardId}
      and ${move.kind} = 'attack'
  ), '')`;
}

/** Builds the compact attack array used by card-level negated cost and damage checks. */
function cardAttacksSql(): SQL {
  const attack = alias(SearchCardAttack, 'card_attack_item');
  const tokens = costTokensSql(sql`${attack.cost}`);
  return sql`(
    select coalesce(jsonb_agg(jsonb_build_object(
      'cost', to_jsonb(${tokens}),
      'damage', ${attack.damage}
    ) order by ${attack.position}), '[]'::jsonb)
    from ${SearchCardAttack} as ${attack}
    where ${attack.cardId} = ${SearchCard.cardId}
  )`;
}

/** Builds one structured weakness or resistance array expression for command handlers. */
function modifiersJsonSql(kind: 'weakness' | 'resistance'): SQL {
  const modifier = alias(SearchCardModifier, `card_${kind}_modifier`);
  return sql`(
    select coalesce(jsonb_agg(jsonb_build_object(
      'type', ${modifier.type},
      'value', coalesce(${modifier.valueText}, '')
    ) order by ${modifier.position}), '[]'::jsonb)
    from ${SearchCardModifier} as ${modifier}
    where ${modifier.cardId} = ${SearchCard.cardId}
      and ${modifier.kind} = ${kind}
  )`;
}

/** Builds the active localization locale list used by negated language checks. */
function localizationLocalesSql(): SQL {
  const localization = alias(SearchCardLocalization, 'all_locale_localization');
  return sql`array(
    select ${localization.locale}::text
    from ${SearchCardLocalization} as ${localization}
    where ${localization.cardId} = ${SearchCard.cardId}
      and ${localization.deletedAt} is null
  )`;
}

/** Flat projection column expressions matching the original search view shape. */
const projectionSearchTable = {
  cardId:               SearchCard.cardId,
  ambit:                SearchCard.ambit,
  kind:                 SearchCard.kind,
  subtype:              SearchCard.subtype,
  markers:              SearchCard.markers,
  stage:                SearchCard.stage,
  level:                SearchCard.level,
  hp:                   SearchCard.hp,
  types:                SearchCard.types,
  weakness:             modifiersJsonSql('weakness'),
  resistance:           modifiersJsonSql('resistance'),
  retreat:              SearchCard.retreat,
  locale:               SearchCardLocalization.locale,
  name:                 SearchCardLocalization.name,
  rubyName:             SearchCardLocalization.rubyName,
  evolvesFrom:          SearchCardLocalization.evolvesFrom,
  text:                 localizationTextSql(),
  abilityNames:         abilityNamesSql(),
  rules:                rulesTextSql(),
  attackPosition:       SearchCardAttack.position,
  attackName:           attackNameSql(),
  attackCost:           costTokensSql(sql`${SearchCardAttack.cost}`),
  attackDamage:         SearchCardAttack.damage,
  attackDamageValue:    SearchCardAttack.damageValue,
  attackDamageModifier: SearchCardAttack.damageModifier,
  allAttackNames:       allAttackNamesSql(),
  cardAttacks:          cardAttacksSql(),
  printLangs:           SearchCard.printLangs,
  localizationLocales:  localizationLocalesSql(),
} as unknown as ProjectionSearchTable;

/** Matches the localization language or any print language using projection arrays. */
function projectionLangHandler(args: {
  value:     string | RegExp;
  operator:  string;
  qualifier: string[];
  argType?:  CommandArgType;
}, ctx: { table: ProjectionSearchTable }): SQL {
  const { value, operator, qualifier, argType } = args;
  if (typeof value !== 'string') {
    throw new QueryError({ type: 'invalid-query' });
  }

  const matchTerm = (term: string): SQL => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    const parts = operator === '=' ? [term] : term.split(',');
    if (parts.length === 0 || parts.some(part => !pokemonLocale.safeParse(part).success)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const localeList = sql.join(parts.map(part => sql`${part}`), sql`, `);
    const hasPrintLanguage = sql`exists (
      select 1
      from unnest(${ctx.table.printLangs}) as print_language(value)
      where print_language.value::text in (${localeList})
    )`;

    if (!qualifier.includes('!')) {
      return or(
        sql`${ctx.table.locale}::text in (${localeList})`,
        hasPrintLanguage,
      )!;
    }

    const hasLocalizationLanguage = sql`exists (
      select 1
      from unnest(${ctx.table.localizationLocales}) as localization_language(value)
      where localization_language.value in (${localeList})
    )`;

    return and(
      sql`not (${hasLocalizationLanguage})`,
      sql`not (${hasPrintLanguage})`,
    )!;
  };

  if (argType === 'id') {
    return matchValueGroups(splitValueGroups(value), matchTerm);
  }

  return matchTerm(value);
}

/** Projection-specific language command preserving the original command metadata. */
const projectionLangCommand = new ServerCommand({
  options: commands.lang.options,
  kind:    commands.lang.kind,
  handler: projectionLangHandler as never,
}) as unknown as CommonServerCommand;

const supportedCommandIds = new Set([
  'raw',
  'name',
  'ruby',
  'text',
  'attack',
  'attack-cost',
  'attack-damage',
  'ability',
  'rule',
  'evolves-from',
  'kind',
  'type',
  'subtype',
  'marker',
  'stage',
  'level',
  'hp',
  'retreat',
  'weakness',
  'resistance',
  'lang',
  'ambit',
]);

const pgCommands = Object.values(commands) as CommonServerCommand[];
const projectionCommands = pgCommands.map(command =>
  command.options.id === 'lang' ? projectionLangCommand : command);
const supportedCommands = projectionCommands.filter(command =>
  supportedCommandIds.has(command.options.id ?? ''));

/** Builds the locale-ranked displayed name subquery over projected localizations. */
function projectionDisplayNameSql(cardId: SQLWrapper, lang: string): SQL {
  const localization = alias(SearchCardLocalization, 'display_name_localization');
  return sql`(
    select ${localization.name}
    from ${SearchCardLocalization} as ${localization}
    where ${localization.cardId} = ${cardId}
      and ${localization.deletedAt} is null
    order by ${localeRankCase(localization.locale, lang)} asc,
      ${localization.locale}::text asc
    limit 1
  )`;
}

/** Extracts the requested sort value from a resolved logical request. */
function sortValue(request: QueryRequest, options: SearchOption): string {
  for (const sort of request.result.sort) {
    if (sort.kind === 'dsl' && typeof sort.command.value === 'string') {
      return sort.command.value;
    }
    if (sort.kind === 'request') {
      return sort.value;
    }
  }
  return options.orderBy ?? 'name+';
}

/** Builds the deterministic order expressions over the projection tables. */
function orderSql(
  request: QueryRequest,
  options: SearchOption,
  card: ReturnType<typeof alias<typeof SearchCard, 'ordered_card'>>,
  candidate: ReturnType<typeof alias<typeof SearchCardCandidatePrint, 'ordered_candidate'>>,
): SQL[] {
  const parts = parsePokemonOrderValue(sortValue(request, options));
  if (parts == null) {
    throw new QueryError({ type: 'invalid-query' });
  }

  const sort = (expression: SQL, direction: 'asc' | 'desc'): SQL => (
    direction === 'asc'
      ? sql`${expression} asc nulls last`
      : sql`${expression} desc nulls last`
  );

  const sorter: SQL[] = [];
  for (const { field, direction } of parts) {
    switch (field) {
    case 'name':
      sorter.push(sort(projectionDisplayNameSql(card.cardId, options.lang), direction));
      break;
    case 'release-date':
      sorter.push(sort(sql`${candidate.releaseDate}`, direction));
      break;
    case 'set':
      sorter.push(sort(sql`${candidate.set}`, direction));
      break;
    case 'number':
      sorter.push(sort(sql`(case when ${candidate.number} ~ '^[0-9]' then 0 else 1 end)`, direction));
      sorter.push(sort(sql`(case when ${candidate.number} ~ '^[0-9]' then substring(${candidate.number} from '^[0-9]+')::bigint else 0 end)`, direction));
      sorter.push(sort(sql`regexp_replace(${candidate.number}, '^[0-9]+', '')`, direction));
      sorter.push(sort(sql`${candidate.number}`, direction));
      break;
    case 'hp':
      sorter.push(sort(sql`${card.hp}`, direction));
      break;
    case 'level':
      sorter.push(sort(sql`${card.level}`, direction));
      break;
    case 'retreat':
      sorter.push(sort(sql`(case when ${card.kind} = 'pokemon' then ${card.retreat} else null end)`, direction));
      break;
    default:
      throw new QueryError({ type: 'invalid-query' });
    }
  }

  sorter.push(sql`${card.cardId} asc`);
  return sorter;
}

/** Measures one optional async stage when the request asked for timings. */
function measured<T>(
  timing: SearchTimingRecorder | undefined,
  key: string,
  operation: () => PromiseLike<T>,
): Promise<T> {
  return timing == null
    ? Promise.resolve(operation())
    : timing.measure(key, operation);
}

/** Measures one optional synchronous stage when the request asked for timings. */
function measuredSync<T>(
  timing: SearchTimingRecorder | undefined,
  key: string,
  operation: () => T,
): T {
  return timing == null ? operation() : timing.measureSync(key, operation);
}

/** Executes exact Pokémon searches against the PostgreSQL search projection. */
export class PokemonPgSearchAdapter implements SearchAdapter<NormalResult, SearchOption> {
  constructor(private readonly database: () => SearchDb = getPokemonDb) {}

  /** Describes the projection-covered card, localization, and language commands. */
  descriptor(): DatasetDescriptor {
    return {
      commands: supportedCommands.map(command => describeLogicalCommand(
        command.options,
        command.options.id ?? '',
        command.options.logical?.witness ?? [],
      )),
      result: { sort: true, group: false, page: true, total: true, ambit: true, lang: true },
    };
  }

  /** Routes print conditions, unsupported commands, bad sorts, and missing data to original SQL. */
  plan(request: QueryRequest): CoveragePlan {
    if (!datasetReady()) {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The Pokémon search projection is not ready.' }],
      };
    }

    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }

    for (const sort of request.result.sort) {
      if (sort.kind === 'dsl') {
        const value = sort.command.value;
        if (typeof value !== 'string' || parsePokemonOrderValue(value) == null) {
          return {
            type:   'original',
            reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the projection.' }],
          };
        }
      }
      if (sort.kind === 'request' && parsePokemonOrderValue(sort.value) == null) {
        return {
          type:   'original',
          reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the projection.' }],
        };
      }
    }

    return { type: 'exact' };
  }

  /** Compiles the covered filter against projected columns and normalized child tables. */
  compileFilter(request: QueryRequest): SQL {
    if (this.plan(request).type !== 'exact') {
      throw new Error('The Pokémon accelerated search dataset or coverage is not exact.');
    }

    const compiled = compileQueryRequest({
      ...request,
      result: { ...request.result, sort: [] },
    }, projectionCommands, projectionSearchTable);
    if (compiled.query == null) {
      throw new Error('A fully covered Pokémon accelerated request must compile to a filter.');
    }

    return compiled.query;
  }

  /** Runs the projection query and shapes complete basic rows through their page details. */
  async execute(request: QueryRequest, options: SearchOption): Promise<NormalResult> {
    const startedAt = performance.now();
    const { landing, result } = await this.runProjected(request, options);
    const refs = result.items.flatMap(item => item.print == null
      ? []
      : [{
        cardId: item.cardId,
        set:    item.print.set,
        number: item.print.number,
        lang:   item.print.lang,
      }]);
    const database = options.database ?? this.database();
    const rows = await measured(options.timing, 'result-shaping', () =>
      loadSearchItems(database, refs, options.lang));

    return {
      result:    rows.map(row => row.full),
      total:     result.total,
      page:      options.page,
      totalPage: Math.ceil(result.total / options.pageSize),
      elapsed:   Math.round(performance.now() - startedAt),
      ambit:     landing,
    };
  }

  /** Shapes compact list rows directly from the projection without domain detail reads. */
  async executeEssential(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    const startedAt = performance.now();
    const { landing, result } = await this.runProjected(request, options);
    const rows = measuredSync(options.timing, 'essential-result-shaping', () =>
      result.items.flatMap(item => item.print == null
        ? []
        : [essentialCardSearchItem.parse(item) as EssentialCardSearchItem]));

    return {
      result:    rows,
      total:     result.total,
      page:      options.page,
      totalPage: Math.ceil(result.total / options.pageSize),
      elapsed:   Math.round(performance.now() - startedAt),
      ambit:     landing,
    };
  }

  /** Compiles and executes one request across the shared ambit widening ladder. */
  private async runProjected(request: QueryRequest, options: SearchOption) {
    const filter = measuredSync(options.timing, 'query-compilation', () => this.compileFilter(request));
    const { explicit, pinned } = detectAmbit(options.dsl);

    return searchWithAmbitCeiling({
      pinned,
      explicit,
      start: options.ambit,
      run:   ceiling => this.queryProjection(request, options, filter, ceiling),
    });
  }

  /** Fetches one page of projected items and totals under an ambit ceiling. */
  private async queryProjection(
    request: QueryRequest,
    options: SearchOption,
    filter: SQL,
    ceiling: Ambit | null,
  ): Promise<ProjectedPage> {
    const dataset = activeDataset;
    if (dataset == null) {
      throw new AcceleratedSearchFallbackError();
    }

    const orderedCard = alias(SearchCard, 'ordered_card');
    const orderedCandidate = alias(SearchCardCandidatePrint, 'ordered_candidate');
    const itemCard = alias(SearchCard, 'result_card');
    const itemCandidate = alias(SearchCardCandidatePrint, 'result_candidate');
    const displaySource = alias(SearchCardLocalization, 'display_source');
    const displayRow = alias(SearchCardLocalization, 'display_row');

    const orderTerms = orderSql(request, options, orderedCard, orderedCandidate);
    const publicationReady = dataset.pgFingerprint == null
      ? sql`TRUE`
      : sql`EXISTS (
        SELECT 1 FROM public.search_publication_metadata publication
        WHERE publication.game = 'pokemon'
          AND publication.ready
          AND publication.data_version = ${dataset.dataVersion}
          AND publication.pg_fingerprint = ${dataset.pgFingerprint}
          AND COALESCE(publication.release_hash, '') = ${dataset.releaseHash ?? ''}
          AND publication.schema_version = ${LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon}
      )`;

    const query = sql`
      WITH filtered AS MATERIALIZED (
        SELECT DISTINCT ${SearchCard.cardId} AS card_id
        FROM ${SearchCard}
        LEFT JOIN ${SearchCardLocalization}
          ON ${SearchCardLocalization.cardId} = ${SearchCard.cardId}
          AND ${SearchCardLocalization.deletedAt} IS NULL
        LEFT JOIN ${SearchCardAttack}
          ON ${SearchCardAttack.cardId} = ${SearchCard.cardId}
        WHERE ${SearchCard.deletedAt} IS NULL
          AND (${filter})
          ${ceiling == null ? sql`` : sql`AND ${SearchCard.ambit} <= ${ceiling}::ambit`}
      ),
      totals AS (SELECT count(*)::int AS total FROM filtered),
      page AS (
        SELECT filtered.card_id,
          row_number() OVER (ORDER BY ${sql.join(orderTerms, sql`, `)}) AS position
        FROM filtered
        JOIN ${SearchCard} AS ${orderedCard}
          ON ${orderedCard.cardId} = filtered.card_id
        LEFT JOIN ${SearchCardCandidatePrint} AS ${orderedCandidate}
          ON ${orderedCandidate.cardId} = filtered.card_id
          AND ${orderedCandidate.requestLocale} = ${options.lang}::pokemon.locale
          AND ${orderedCandidate.deletedAt} IS NULL
        ORDER BY position
        LIMIT ${options.pageSize}
        OFFSET ${(options.page - 1) * options.pageSize}
      )
      SELECT ${publicationReady} AS "publicationReady",
        totals.total,
        COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'cardId', ${itemCard.cardId},
              'ambit', ${itemCard.ambit},
              'locale', ${displayRow.locale},
              'name', ${displayRow.name},
              'rubyName', ${displayRow.rubyName},
              'kind', ${itemCard.kind},
              'subtype', ${itemCard.subtype},
              'markers', ${itemCard.markers},
              'stage', ${itemCard.stage},
              'level', ${itemCard.level},
              'hp', ${itemCard.hp},
              'types', ${itemCard.types},
              'retreat', ${itemCard.retreat},
              'print', CASE WHEN ${itemCandidate.cardId} IS NULL THEN NULL ELSE jsonb_build_object(
                'set', ${itemCandidate.set},
                'setCode', ${itemCandidate.setCode},
                'setName', ${itemCandidate.setName},
                'number', ${itemCandidate.number},
                'lang', ${itemCandidate.lang},
                'rarity', ${itemCandidate.rarity},
                'regulationMark', ${itemCandidate.regulationMark},
                'stamp', ${itemCandidate.stamp},
                'edition', ${itemCandidate.edition},
                'releaseDate', ${itemCandidate.releaseDate},
                'pieceFormat', ${itemCandidate.pieceFormat},
                'image', jsonb_build_object(
                  'key', ${itemCandidate.imageKey},
                  'width', ${itemCandidate.imageWidth},
                  'height', ${itemCandidate.imageHeight}
                )
              ) END
            ) ORDER BY page.position
          ) FILTER (WHERE page.card_id IS NOT NULL),
          '[]'::jsonb
        ) AS items
      FROM totals
      LEFT JOIN page ON TRUE
      LEFT JOIN ${SearchCard} AS ${itemCard}
        ON ${itemCard.cardId} = page.card_id
      LEFT JOIN LATERAL (
        SELECT ${displaySource.locale} AS locale,
          ${displaySource.name} AS name,
          ${displaySource.rubyName} AS ruby_name
        FROM ${SearchCardLocalization} AS ${displaySource}
        WHERE ${displaySource.cardId} = ${itemCard.cardId}
          AND ${displaySource.deletedAt} IS NULL
        ORDER BY ${localeRankCase(displaySource.locale, options.lang)} ASC,
          ${displaySource.locale}::text ASC
        LIMIT 1
      ) AS ${displayRow} ON TRUE
      LEFT JOIN ${SearchCardCandidatePrint} AS ${itemCandidate}
        ON ${itemCandidate.cardId} = page.card_id
        AND ${itemCandidate.requestLocale} = ${options.lang}::pokemon.locale
        AND ${itemCandidate.deletedAt} IS NULL
      GROUP BY totals.total`;

    let rows: Array<{ publicationReady: boolean, total: number, items: ProjectedItem[] | null }>;
    try {
      const database = options.database ?? this.database();
      const run = () => database.execute<{
        publicationReady: boolean;
        total:            number;
        items:            ProjectedItem[] | null;
      }>(query);
      rows = await measured(options.timing, 'database-search-query', run);
    } catch (error) {
      const cause = error as { code?: string, cause?: { code?: string } };
      if (cause.code === '42P01' || cause.cause?.code === '42P01') {
        activeDataset = null;
        throw new AcceleratedSearchFallbackError();
      }
      throw error;
    }

    const row = rows[0];
    if (dataset.pgFingerprint != null && row?.publicationReady !== true) {
      activeDataset = null;
      throw new AcceleratedSearchFallbackError();
    }

    return {
      total: Number(row?.total ?? 0),
      items: Array.isArray(row?.items) ? row.items : [],
    };
  }
}

/** Exposes the compact result contract over the shared accelerated reader. */
export class PokemonPgEssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  constructor(private readonly full: PokemonPgSearchAdapter = new PokemonPgSearchAdapter()) {}

  /** Reuses the full adapter's command coverage descriptor. */
  descriptor(): DatasetDescriptor {
    return this.full.descriptor();
  }

  /** Reuses the full adapter's coverage plan. */
  plan(request: QueryRequest): CoveragePlan {
    return this.full.plan(request);
  }

  /** Executes and shapes compact essential rows from the projection. */
  execute(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    return this.full.executeEssential(request, options);
  }
}

export const pokemonPgSearchAdapter = new PokemonPgSearchAdapter();
export const pokemonPgEssentialSearchAdapter = new PokemonPgEssentialSearchAdapter(pokemonPgSearchAdapter);
