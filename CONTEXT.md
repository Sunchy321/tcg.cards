# Context

## Search Publication (搜索发布)

### logical data version (逻辑数据版本)
A source-facing label for the logical search dataset. It may stay the same when the serialized search files change.

### release hash (发布哈希)
A content identity used to determine whether search data from separate stores belongs to the same release. It can change independently of the logical data version.

## Hearthstone Announcement (炉石公告)

### Announcement Item (公告条目)
A single change entry inside an announcement. Entity references are mutually exclusive by type: `card_change`/`card_update` use `cardId` (+ `relatedCards`), `set_change` uses `setId`, `rule_change` uses `ruleId`, `format_birth`/`format_death` use none.

### projection (投影结果)
A jsonb column on an announcement item holding the derived display projection so the site can find which items affect a card or format. Both hearthstone and magic announcement items carry this column; `formats` is the list of applicable format IDs, and `cards` differs per game. Hearthstone's `cards` is the flat set of affected card IDs (direct `cardId` + `relatedCards`, plus set→cards fan-out for `set_change`), with the item's own `status` applying uniformly to every fan-out card — status is never stored per card, and divergent per-card outcomes are authored as separate items. Hearthstone's optional `pairedCards` lists the other versions of the item's own card that share a display identity; the card page reads it to show the same change on each version, while the announcement and timeline ignore it. Magic's `formatDates` records each applicable format's event date, while each format-scoped card entry carries `formatId`, `cardId`, `status`, and `effectiveDate`; a missing `formatId` is used for global entries and older projections. Group sentinel expansions retain their real per-card entry dates, and optional `derivedCards` records restrictions removed by set rotation, with each removal scoped to its format and date. The shape is open so future richer projections can add keys without a relational migration. The site queries format membership via jsonb containment (`projection->'formats' @> ...`); the table carries no index for that containment, because the announcement data volume does not warrant one. Magic's `formats` includes only formats whose lifetime contains the target-specific event date. Set changes expanded from format keywords exclude eternal formats; explicitly targeting an eternal format preserves a special set event in its history without creating tracked rotation state. This is the announcement item's own projection column; it is not `hsdata projection`, which derives Hearthstone domain rows from imported snapshots.

### paired card (配对卡)
Another version of the same card — its original print, a core print, or a Caverns of Time reprint — linked by the `copy-from` relation. `count-as-copy-of` is a deck-rule relation, not a display identity. A change authored against one version appears on every paired card's page, but only once in the announcement and timeline.


### projection step (投影)
The derivation that fills an item's `projection` column from its authored fields (format keyword expansion + cardId/relatedCards + set→cards). For Hearthstone it is part of the manual announcement apply, which covers all saved announcements; for Magic it is part of the apply replay — generated for every item at once, with sentinel entries carrying the replay's real per-card entry dates, and never triggered per item. `format_birth`/`format_death` produce no card fan-out; `rule_change` fan-out depends on whether the rule points at a card attribute.

### lastVersion (对比版本)
The comparison version (buildNumber) of an announcement or item, informally called "prevVersion". Defaults to `version` when empty. Item-level values override announcement-level values.

### group (分组)
A finite display-grouping key on card-level items that belong to a coordinated batch, typically a bulk rotation or a battlegrounds card-type refresh. Allowed values are fixed by the hearthstone model enum: `core_rotation`, `bg_hero`, `bg_minion`, `bg_trinket`, `bg_tavern_spell`, `bg_anomaly`. Same-group items in the same place collapse/expand together on the site to save space.

### update entity (更新实体)
The site's display grouping of card-level items. The entity card of a group is the `relatedCards` entry when an item has related cards, otherwise the item's own `cardId`. An item whose `cardId` carries `relatedCards` is demoted to a parent — it does not become an entity itself, its update is embedded under each related card (an item with multiple related cards is embedded under each). An entity aggregates every item where it is the `cardId` (its own update, rendered without the parent id) or a related card (the parent's update, rendered with the parent id). The entity's displayed status is its own item's status, or a combined status computed from the contributing items (single distinct status wins; multiple significant statuses → `rework` if present else `tweak`; multiple non-significant statuses → `tweak`).

### delta
A per-side display correction on a card-level item: `{ prev?: Partial<RenderModel>, curr?: Partial<RenderModel> }`. Each side is merged onto the resolved render model of the corresponding image before rendering. Display-only; never a data patch.

### glow
Part-level highlight markers on an item: `{ part, type: 'buff' | 'nerf' | 'rework' | 'neutral' }[]`. `rework` marks a functional redesign that is not directionally stronger or weaker; `neutral` marks a presentation or wording change without gameplay impact. An optional field on renderModel. When present, affects renderHash. curr images carry glow; prev/base images have no glow — their renderHash equals the existing `entity_localizations.renderHash`, enabling natural deduplication.

### prev image / curr image (前图 / 后图)
The two rendered images of a `card_update` item: prev = the card at `lastVersion`, curr = the card at `version` with glow applied.

### base image (base 图)
The single rendered image of a `card_change` item (the card at the item's version, no glow). Rendered on demand because the asset may not exist yet.

### item rendering (条目渲染)
Rendering happens in the console editor (desktop runtime + local renderer); the public site only displays already-generated images. Each side resolves strictly from the imported entity revision at that side's version; a missing revision is an error (no cross-side fallback, no synthesis).

### render hash for announcement items (公告条目渲染哈希)
A single formula: `SHA256(canonicalize(renderModel))`. renderModel incorporates glow when the item carries it (curr side). When glow is absent (prev / base sides), the renderModel is identical to the entity's stored renderModel → the hash equals `entity_localizations.renderHash`, enabling natural deduplication with existing card images. The hash is computed on the fly by both the editor (rendering) and the site (URL construction) via a shared utility; no pre-stored column is needed.

### rendering parameters (渲染参数)
zone = `hand`, premium = `normal` (fixed). template = `battlegrounds` when the item's format is `battlegrounds`, otherwise `normal`. category = `glow` when the renderModel includes glow (curr side), otherwise `base` (prev / base sides). The editor provides a language selector; selecting a specific language renders only that language, while "all languages" renders all supported locales. The selector value persists in localStorage across page switches.

## Hearthstone Card Image Cleanup (炉石卡图清理)

### related image (相关图片)
When cleaning soft-deleted rows, whether a card image is "related" is decided by the `renderHash` of the cleared `entity_localizations` rows — not by `cardId`. Images live as bucket files keyed by `renderHash`; the `card_image_assets` rows are only secondary consistency metadata.

### orphaned image (孤立图片)
An image asset whose `renderHash` is no longer referenced by any live (non-soft-deleted) `entity_localizations` row. Cleanup deletes only orphaned images: the orphaned set is `{renderHash of cleared rows} − {renderHash still referenced by live rows}`. Deleting a still-referenced `renderHash` would break surviving rows that share identical card content.

### purge (清除软删除行)
The manual cleanup operation that hard-deletes all soft-deleted rows from the local `entities` / `entity_localizations` / `entity_relations` tables. Runs as the `hearthstone_purge` task; when the image bucket is configured it also deletes the orphaned images of those rows, in the order files first, then tables. The bucket files are the primary object; `card_image_assets` rows are only secondary consistency metadata. Announcements are not protected — deleted images are deterministically re-rendered on demand.

## Task System (任务系统)

### interrupted (已中断)
A persisted unfinished run state entered when the execution environment (task host or Worker) disappeared while the run was stopped inside a stage with a durable checkpoint. Distinct from a manual `paused`: it still occupies its task type's single unfinished slot, never resumes automatically, and shows "已中断，等待继续"; a manual continue launches a fresh Worker that re-enters the stage from the persisted progress. Runs without a durable checkpoint — or whose task definition is missing or has a different version — become `abandoned` instead, freeing the slot. A manually paused run with a durable checkpoint keeps its `paused` state across restarts.

### Task Definition
Definition of a task type, defining its lifecycle hooks weakly typed (current) or strongly typed (target). Being migrated to a generic definition with explicit per-task type parameters. Uses a builder API: `createDefinition().input(zod).output(zod).scope({...}).context({...}).stage(...)`.

### Task Input
The task-level input declared via a Zod schema. Type `TInput`. Passed into the first stage's `entry` as `input` and into `context.init()`.

### Task Output
The task-level output declared via a Zod schema. Type `TOutput`. Stored in the `task_runs.result` JSONB column. The last stage's `run` (simple) or `exit` (chunked) return type must match the output schema.

### Task Scope
A separate declaration from input. Contains a literal `type` and a `resolve` function that extracts `{ key, snapshot }` from the task input. Used for single-slot enforcement per `(taskType, scopeType, scopeKey)`.

### Task Ctx
A context object that lives for the entire task run. Initialized in `context.init()` when the task is created. Accessible by all stage hooks. Must only contain data that does NOT depend on stage ordering — resources (db connections), immutable flags, and resolved configuration. Stage-to-stage data must flow through the exit/input chain, not through ctx mutation.

### Stage
A step in the task execution pipeline. Two kinds:
- **Simple stage**: Has a `handler` hook that executes atomically. Input from previous stage's output. Returns output for next stage.
- **Chunked stage**: Has `entry` (prepare, determines total), `block` (called per block), `exit` (finalize, returns output for next stage). Framework checks pause/cancel between `block` calls. Each `block` receives the previous `block`'s return value as `blockInput`.

### Stage I/O
Each stage receives the previous stage's output as its `input`. The first stage receives the task-level `input` as its `input`. The last stage's `handler`/`exit` return type must match the task-level `output` schema.

### Block Input
Data passed between consecutive `block` calls within a chunked stage. The first `block` receives the `blockInput` returned by `entry`. Each subsequent `block` receives the previous `block`'s return value. Terminated by `{ done: true }`.

### Block Progress
Reported via a `progress` callback within `block` hooks. Type varies by the stage's `progressMode`:
- `bounded`: `{ done: number; total: number; segments?: [...] }`
- `unbound`: `{ done: number }`
- `simple`: no arguments

## User Configuration (用户配置)

### lang
The UI display language, controlling the interface text locale (i18n). A cross-game setting stored in the global config.

### locale
The game data language preference, controlling card images, avatars, search result ranking. Per-game setting stored in each game's config.

### global config (全局配置)
Cross-game user configuration identified by `game_id = 'global'`. Contains `lang`, `gameLocales` (a map of each game's locale), and other cross-game preferences. Stored in `public.user_configs` and synced to a cross-domain cookie for SSR hydration and cross-site access.

### game config (游戏配置)
Per-game user configuration identified by the game schema name (e.g., `hearthstone`, `magic`). Contains game-specific preferences like `locale`, search layout, and display options. Stored in `public.user_configs` and synced to localStorage for per-origin access.

### anonymous UUID (匿名标识)
A UUID generated on first visit and stored in a cross-domain cookie. Used to associate local config state with an anonymous identity before login. Enables config migration from anonymous to authenticated state.

### config merge (配置合并)
The conflict resolution strategy for syncing: per-key merge with remote winning on conflicting keys (Chrome/Edge model). The inheritance chain for reading is: game config > global config > Zod `.default()`.

### config sync lifecycle (配置同步生命周期)
1. App load: read localStorage (game) + cookie (global), Zod-parse with defaults
2. Login: fetch remote → merge (remote wins on conflict) → write localStorage + cookie → push back (to upload anonymous-only keys)
3. Post-login change: immediate local write → debounced remote push → mark unsynced on failure
4. Page reload (authenticated): localStorage is stale cache, re-fetch remote → merge → update localStorage
5. Logout: stop sync, keep localStorage, operate as anonymous

## API Service & Docs Site (API 服务与文档站)

### API Service (API 服务)
The public data API (`apps/service-api`), reachable at `api.tcg.cards`. A pure machine-facing, read-only REST API for external third-party consumers. Every business request requires an API Key (`Authorization: Bearer <key>`); there is no anonymous access and no session channel in the service. Routes are versioned under `/api/v1/...`, and an unversioned path is also served as a convenience entry pointing at the current latest version, so external consumers do not have to change their address as the version advances. The OpenAPI spec at `/openapi.json` is derived from the game-module registry.

### game module (游戏模块)
A per-game oRPC router (a set of procedures carrying `.route()`/`.input()`/`.output()` metadata and API-side handler queries), living in a per-game folder of the shared `packages/api` package. It is the single source of truth shared by `service-api` (aggregate + mount → serve) and `site-docs` (introspect → document). Query handlers are written per game inside the module and are not shared with the game sites. Adding a game = adding one module folder + registering it, with zero infrastructure changes.

### named enum (命名枚举)
An enum hoisted into a named schema type with a stable identity, so model docs and OpenAPI can reference it by name. Model doc keys take the form `{game}.model.{enum}.{value}`.

### model doc key (模型文档 key)
The vue-i18n message key for field/enum explanations: `{game}.model.{schema}.{field}`, `{game}.model.{enum}.$self`, and `{game}.model.{enum}.{value}`. Localized in `en`/`zhs` TS message files; a build-time script in `site-docs` diffs the expected key set (introspected from the registry) against the message files.

### docs test key (测试 key)
An API key auto-generated for a logged-in docs user on first test click, named by convention (`docs-test`), surfaced and manageable/deletable in `/settings`. It covers all current games and lets the "Try it" panel work without manual key entry while keeping the mandatory-key model intact.

## Data Tracks & Publishing (数据轨道与发布)

### schema track (schema 轨道)
One of the two orthogonal axes of the database layout: `local` (the desktop local build database) and `remote` (the remote serving and control-plane database). `shared` is where table definitions used by both tracks live; it is not a third deployment track. The track and the instance environment are independent, so `remote` on a `dev` instance is a legitimate target.

### instance environment (实例环境)
The second, orthogonal axis of the database layout: `dev` or `prod`. Because it is orthogonal to the schema track, a target like `remote-dev` is expressible; a single conjoined `local/remote ↔ dev/prod` mapping is not.

### publish target (发布目标)
A destination the maintainer creates and names, chosen per publish rather than bound to a game. A direct target carries its own database connection; an account target is the remote itself, reached through the console account and a short-lived database credential issued by the service. The target's name is the stream label, and a batch re-checks the destination's fingerprint before applying, so a later settings change cannot silently publish to a different database. _Avoid_: publish source, publish environment

### publish baseline (发布基线)
The last successfully published state per publish target, kept on the build-authoritative side. It is what the next publish's manifest is diffed against, which is what makes publishing resumable and auditable.

### publish-owned table (发布归属表)
A domain table whose only legitimate writer is the publisher; an out-of-band edit on it is reported as drift rather than merged. Only fields deliberately marked collaborative may be edited on the remote side.

### publish ledger (发布账本)
The remote per-stream record of the last successful publish: which batch, which build range, and the generation fingerprint. It lets the serving side reconcile without the remote database being a build authority, and it carries the operator who ran the publish — the audit trail of who advanced a stream, surviving any local machine.

## Import Pipeline (导入管线)

### hsdata
The Hearthstone data pipeline that replaced the legacy CardDefs.xml import script: CardDefs XML and tag input are imported as source-level snapshots, then hsdata projection normalizes those snapshots into local Hearthstone facts for whole-snapshot publishing to the remote.

### import (导入)
Stores external-source records under a common database shape while preserving their source-level meaning. Import may parse a source into its storage representation, but generally does not normalize it into domain facts; versioning and soft deletion are uncommon at this boundary.

### data projection (数据投影)
Combines multiple imported sources, normalizes them into the canonical domain shape, and writes the resulting facts to fact tables. Projection pipelines commonly use soft deletion to retire facts no longer present in rebuilt output.

### hsdata projection (hsdata 投影)
The deterministic Hearthstone data projection that turns imported raw entity snapshots into local domain facts, driven by tag configuration rather than hardcoded rules. It is distinct from the announcement item's `projection` column and from publishing to the remote.

### field state (字段状态)
How one normalized import record reports one candidate field: `provided`, `explicit_null`, `not_provided`, `not_applicable`, or `parse_failed`. Absence has no single representation in this system, and only `provided` plus an allowed `explicit_null` can become a change candidate.

### import decision mode (导入执行模式)
The per-(source, field) risk classification that decides how a candidate is applied: `auto_apply` for low-risk whitelisted external ids and image or preview metadata, `batch_review` for localization text and printable metadata grouped by source, entity, field, and locale, and `manual_review` for core semantic and structural fields. No candidate reaches the database without passing exactly one of these modes.

### trusted desktop importer (受信任 desktop 导入器)
The import trust boundary: the server assumes the desktop's declared source hash is honest and does not prove that the staged snapshots derive from that source. A parser or normalization change is therefore corrected by a full re-import rather than by server-side validation.

### staging snapshot (暂存快照)
An uploaded, not-yet-applied copy of a source snapshot. It is visible only to the import job and is discarded once the formal tables have been switched, so a failed or interrupted import never leaves partial formal rows.

### source mapping (来源映射)
The link from one source feed's record to a card. It is the anchor that makes re-import idempotent, and the only way a record without a usable external code is matched to its existing card. Names never take part in matching.

## Fact Table Rebuildability (事实表可重建性)

### rebuildable fact table (可重建事实表)
A fact table served by a projection pipeline or an edit-review pipeline holds only rows the pipeline regenerates: every value in it is produced by projection from `{game}_data` inputs or by an accepted review action, so wiping the table and re-running the pipeline loses no data. A fact table must not store any datum a wipe-and-reproject would destroy — data that originates outside the sources (manual completions, corrections) lands in `{game}_data` first and reaches fact tables only through the pipeline. `created_at` / `updated_at` / `deleted_at` timestamps are the only exception.

## Field Sync (字段同步)

### field commit (字段提交)
The unit in which a manual edit is expressed and propagated: a container of field-level changes that can be partially accepted, pushed to or pulled from the other side, and is never rewritten once it has taken effect.

### field conflict (字段冲突)
A detected disagreement where a value arriving from the other side cannot be applied deterministically. It carries which side and stage produced it, and must be resolved explicitly, one conflict at a time.

## Local Asset Storage (本地资产存储)

### local asset bucket (本地资产 bucket)
The desktop-configured directory that stores generated image files under exactly the remote object-key layout, so one file and its remote object share a single key and the sync step performs no key rewriting. Producing a file locally and uploading it to the remote are separate, independently retryable actions.

## Search (搜索)

### search DSL (搜索 DSL)
The shared text query language for card search (`cost>=3 class:mage`, `text:战吼`), with a per-game command vocabulary. The URL query string is its only source of truth: the advanced-search panel is a bidirectional view over the same expression tree rather than a separate page, and filters sync into the DSL text without triggering a search.

### Magic type multi-value query (万智牌类别多值查询)
Magic's `t:`, `ot:`, `lt:`, and `pt:` commands accept unquoted lists. In positive values, `,` and `&` combine required terms, while `|` combines alternatives, with the same AND/OR meanings as operators between commands. Quoted and regular-expression values remain literal. Exact-match lists (`=`) select alternatives. Negation applies to the list as a whole; comma lists mean none of the listed terms, while `&` keeps its all-terms meaning before negation. Mixing AND-style separators with `|`, or leaving an empty list item, is an error.

### search projection (搜索投影)
A per-game set of read-optimized tables derived from the game's own domain data for accelerated search (`{game}.search_*`), rebuilt from the facts by the desktop build authority and published as one activation unit with its routing reference data. It is domain data, never user data: it depends only on `{game}` tables and holds nothing the domain tables do not already imply.

### coverage plan (覆盖计划)
The static, database-free classification of one search request against a backend's declared capabilities: `exact` (the backend alone decides results, order, total, and ambit landing), `candidate` (the backend narrows a safe superset that the original path verifies before paging, counting, or widening ambit), or `original` (the unchanged original path runs the whole request). Classification follows capability, never boolean complexity; an unsupported feature anywhere sends the whole request to `original`.

### original search path (原始搜索路径)
Each game's domain-table PostgreSQL search that existed before acceleration. It is kept permanently as the fallback behind every accelerated or local backend and never changes because a planner exists; any request that is unsupported, unverified, or whose data version does not match lands here.
_Avoid_: legacy path (it is not scheduled for removal)

### print condition (印刷条件)
A search condition over a Print's own facts, such as set, collector number, rarity, regulation mark, or artist. Positive print conditions in one logical branch must be satisfied by the same Print; a Print that satisfies the request is preferred as the displayed Print.

### localization condition (本地化条件)
A search condition over one language's wording of a Card, such as its name, effect, or move names. Positive localization conditions in one logical branch must be satisfied by the same localization record. Without an explicit language condition, a request matches every language; an explicit language condition matches when either the wording language or a Print language is that language.

## Card Ambit (收录范围)

### card ambit (收录范围)
A universal per-card classification — `primary`, `additional`, or `full` — expressing the minimum ambit at which the card enters the card pool and search. It is a property of the card, not a search setting: a query selects an ambit as the ceiling and sees every card at or below it, so the ladder is cumulative (primary ⊂ additional ⊂ full), and a query without an ambit command defaults to primary. Unrelated to the task system's task scope, which constrains task execution slots; the two share no name and no meaning.
_Avoid_: tier, scope (as this concept's name)

### primary (常规)
The ambit of cards players normally encounter and directly obtain or play: collectible cards and a game mode's standing, discussable components. The default search ambit.

### additional (附加)
The ambit of cards that appear in games only as derivatives of, or attachments to, other cards — tokens, enchantments, hero powers, ability cards, fun and test cards, special-rule cards — never normally obtainable on their own.

### full (全部)
The ambit of cards that never appear in a game at all: display-only cards, art series, ads, decklists, UI helper entities, development leftovers. As a query value it also means "no ambit restriction".

## Console & Interface (控制台与接口)

### console host capability (宿主能力)
What a console shell can physically do — file system, Git, tool execution, artifact upload — expressed as platform adapters plus a `light | medium | full` capability level. It describes execution ability only, never user roles or page visibility; a shared page must go through the adapter, and an unsupported capability must fail loudly instead of degrading silently.

### interface tier (接口分级)
The capability class an endpoint belongs to, which decides which terminal may call it: `light` for all terminals, `medium` for mobile and desktop, `heavy` for desktop only. Heavy means the operation depends on local repositories, local build state, or bulk processing, and is never exposed to the web terminal.

### internal service (第一方内部服务)
The first-party service (`apps/service-console-api`) that serves the standalone apps: first-party auth and session, the app-facing management API, and long-running task chains. It is not the backend of the public game sites, which each execute their own backend locally, and ordinary third-party API keys must not reach it. Distinct from the public `service-api`, which is third-party facing, key-authenticated, and has no session channel.

### app service (用户态应用服务)
The first-party service (`apps/service-app`) serving the user-facing installable apps (`app-mobile`, `app-desktop`): anonymous public card queries over the same remote game data the game sites serve, plus first-party authenticated user state such as user config sync. It is not a management surface — that remains the internal service — and not the third-party API — that remains the API service.

## Hearthstone Cards (炉石卡牌)

### card relation (卡牌关联关系)
A static, exportable card-domain fact that groups an entity with the entities it belongs with — hero power, triple, buddy, and token or entourage relations. Relations live in the game schema and not the app schema, because they are not user state, and they are regenerated by import and projection. The relation kinds the projection currently generates are a subset of the kinds the site's grouping understands.

### dbfId (炉石内部数字 ID)
A Blizzard-internal numeric id carried by Hearthstone sources and imports. The import's dbf→set mapping depends on it, so it is an identity-bearing number for a set even though it is not the set's canonical id.

## Hearthstone Power Logs (炉石 Power 日志)

### GameState stream (GameState 日志流)
The Power.log stream that records game-state updates as the client receives them. Its power-list markers delimit state-update batches.

### PowerTaskList stream (PowerTaskList 任务流)
The Power.log stream that records queued game work as it executes in the client. Each task list has an ID; `ParentID` links it to a parent task list, and `PreviousID` identifies a preceding task list. It can repeat state changes also recorded in GameState as those changes are processed for the client.

## Magic (万智牌)

### series display choice (系列展示选择)
The maintainer's shared selection of a series symbol style and its double-faced card icons. It applies to the series for all viewers and remains independent of imported series metadata.

### digital release set (数字发行系列)
The `DigitalReleaseSet` identifies the set in which a card was digitally released, corresponding to Scryfall's set and the project's set identity. `ExpansionCode` identifies the set symbol printed on the card and can differ from the digital release set.

### cardId (卡牌身份)
A card's stable identity across versions. The default derivation is the slug of the normalized English name, applied for most games as closely as possible. Even when the slug cannot be derived (name collisions, renamed cards), the invariant holds: the same cardId must always be treated as the same card logically. A card's base version and its rebalanced versions share one cardId.

### slug resolution (slug 人工裁决)
The manual resolution recorded in `magic_data.card_slug_resolutions`, mapping a disambiguated cardId slug to a Scryfall oracle_id. When the match step finds multiple distinct oracle cards normalizing to the same slug (same English name — a paper card and its online rebalance, or genuine duplicate names), the whole group is held for review instead of auto-inserting, so a primary-key collision never occurs. A human confirms whether they are the same card (merged under one cardId) or different cards; for different cards a human assigns a semantically meaningful disambiguated slug (e.g., an `-alchemy` / `-token` suffix), recorded in that table. Disambiguation is always human-specified, never auto-generated. ADR-0001 records the same mechanism under the name "slug annotation table".

### anchor row (锚行)
The single scryfall row a card's identity and content derive from. Normally the oracle's first English row (ordered by set, then collector number); match and assembly anchor on the same row, so the match slug and the assembled cardId always agree. An oracle whose every row is non-English (a foreign-only printing, e.g. the Sega Dreamcast promos in `psdg`) has no English anchor and falls back to one representative non-English row — the same row on both sides. An anchor whose name reduces to an empty slug (a non-Latin name) is held for review instead of projecting a garbage cardId.

### localization authority (本地化权威)
The card's localized text of record, one row per (card, version, locale, source), in `magic_data.card_localization_authorities`. At most one row exists per (card, locale): the `source` names the role that row plays, and a locale never carries two rows. The display rows (`card_localizations` / `card_part_localizations`) are derived from it, so the authority is the text a reader actually sees. The provenance triple `sourceSet`/`sourceNumber`/`sourceReleaseDate` records which print established the text, and is written only for rows whose text really is print-established — a row that uses MTGCH is overwritten by MTGCH whatever print it anchors to, so it records no print. It lives in `magic_data`, outside the published fact-table set.
_Avoid_: unified localization, unified

### official standard row (官方标准文本行)
A localization row whose text is the oracle-aligned text in the **official style** for that language. MTGCH supplies it for Simplified Chinese — the community translation translates the oracle text in the official style, so it is what an official row would hold. In every other language no oracle-aligned source exists yet, and the newest print's text stands in for it until one does. Its `source` is the empty string.

### folk substitute row (民间替代行)
A localization row that exists because no official standard row could be formed — most often because the card's name has no official translation in that language. It carries community translation text, and is the only case in which a community source appears in the localization layer. Its `source` is the community source id (for Magic, `mtgch`).

### localized (译本)
The card page's default text mode, showing the localization authority's text for the selected language. It stands beside `oracle` (原文), the English oracle text, and `printed` (印文), the text as printed on one specific card.
_Avoid_: unified

### print surface (印刷面)
The name, type line, and rules text belonging to one specific printing, distinct from a card's localized oracle text. For Simplified Chinese, MTGCH supplies these values per print; missing fields fall back individually to Scryfall printed text and then English oracle text.

### card version (卡牌版本)
A temporal state of a card whose effect was modified over time (a Hearthstone-style buff/nerf). A card has a base version plus zero or more later versions. The base version carries no date; each later version carries its effective date. A card can be modified multiple times, including back to its original content. A version reference with no date resolves to the latest version (the most recent later version, or the base if there is none). Each version is stored as a complete record carrying the full card content (name, typeline, text, stats), never as a delta from another version. A paper card and its online rebalance that are used in different contexts (online version vs paper version) are a split of nature — they are TWO separate cards, not versions of one card. Scryfall does not record balance-change history, so the import produces only the current (base) state; version records are authored manually in the future and are not part of the current import task. The version dimension is reserved as a column in the fact-table primary key (base = empty string, later version = date); the design also leaves room for Oracle errata states.

### data source ownership (数据来源分工)
Scryfall supplies the majority of card data, the data skeleton, and the localization text of every language that has no oracle-aligned source — for those languages the newest print's text stands in as the official standard row. MTGCH supplies community Simplified Chinese from its exported JSONL dataset (no web API); for zhs it is what the official standard row holds, because it translates the oracle text in the official style. MTGJSON supplies set-related data (still on the Scryfall skeleton) and is NOT a Simplified-Chinese source: its zhs coverage is only ~34% overall and confined to a 2018-2023 window — official zhs ceased after 2024 (normal), but MTGJSON also lacks the historical zhs that has existed since the 1990s, so the printed Chinese comes from Scryfall's zhs print rows while the standard Chinese comes from MTGCH. Gatherer still has an import task and a crawler, but the projection no longer consumes any of its data.

### localization source (本地化来源)
The named **role** of a localization row — never the name of the translator. It is a small, fixed-per-game list stored as plain text (no enum, no migration); for Magic it is exactly two values: `''` for an official standard row and `mtgch` for a folk substitute row. The column is non-null with `''` as the default. The role set is NOT the import-source list — most import sources contribute no localization. Structured card fields (cost, stats, colors, keywords) come from a single authoritative oracle and carry no source. Print localization follows the same split-by-lang/source row model so it can participate in queries; it is never embedded in JSON.

### name ruby (卡名注音)
The phonetic annotation (振り仮名) of a localized card name, stored as an **annotation string** — base runs each followed by its kana reading in full-width parentheses (`包囲（ほうい）の搭（とう）`) — in its own `ruby_*` column beside the name, never inside the name. Storage canonical form is full-width; half-width input is normalized. Rendered as native `<ruby>` markup by the shared `NameRuby` component; an annotation whose base runs do not rebuild the displayed name is dropped (a wrong reading is worse than none, and absence degrades to the plain name). The reading is drawn by CSS from a data attribute, so copying a name never picks up the reading. ADR-0013 records the format.

### name ruby authority (注音权威)
`magic_data.name_rubies` — the mapping of record from the currently used name to its reading: one row per (lang, kind, name), `set:number` exceptions for names whose printed reading differs between printings (print rows keep printing errors, so the variants stay representable), `source` naming the role that supplied it (`mtga_loc`, `scryfall_salvage`, `manual`), and a `draft`/`reviewed` status — only reviewed rows take effect. It is deliberately NOT a column of the localization authority: readings arrive from other sources than the scryfall/MTGCH text chain. It reaches the result tables only through one resolver — the magic-project projection, or the write-through that a console promotion/edit triggers immediately. Managed on the console's 卡名注音 page.

### image source (卡图来源)
The provenance stored on a print's image: `manual`, `mtgch`, `mtgflame`, `hunterer`, `scryfall`, or `gatherer`. The first four form the upload group — hand-made, community, watermark, and legacy-sourced images that batch download tasks must never overwrite under any `force` setting. `scryfall` and `gatherer` are pure download sources; `mtgch` is both — an upload source for hand-imported archives and a download source that fetches the simplified-Chinese scans mtgch hosts under the English print's scryfall card id, whose images keep the `mtgch` provenance and its upload-group protection. A locally imported image is never overwritten by re-projection.

### asset images (资产图片)
The per-game ledger of the image files the deployment locally holds: one row per file in the asset store, carrying its content hash, dimensions, byte size, quality, and `image source` provenance. Every game keeps its own table under the same name and structure in `{game}_data` (`asset_images`), named after the `asset_<type>` family whose generic fallback is `asset_files` — a file lives in exactly one table of the family, and a type earns its own table once it needs columns of its own. The ledger lives outside the fact tables and survives fact-table rebuilds: the magic projection fills a print's image fields from this ledger, so `image_info` on a print is derived truth rather than self-preserved state. One deliberate exception to the row-per-file rule: a `placeholder` row asserts that a key deliberately has no image and that download tasks must not fetch one — written by the no-image mark and the backfill pass that mirrors a placeholder fact, it lives in the ledger where a fact-table rebuild cannot wash it away. A forced import pass is the explicit override that ignores the tombstone and fetches anyway. Clearing images is a reset, not a mark: it deletes the ledger rows of its scope — real ones and stale no-image pins alike — and lands the prints in the `missing` state, so ordinary import passes may fetch their images again.

### print commit (印刷提交)
`magic_data.print_commits` — the manual submission that completes a whole print position no source records, one row per (scryfall oracle id, set, number, lang). It is the whole-print sibling of a field commit: the submission vocabulary has exactly two granularities, the whole print and the field. A commit carries optional per-face printed surfaces, whitelisted print metadata overrides (absent fields clone the position's English print — same position only; without one the commit stays unprojected), an `origin` (auto candidate / manual form / batch import), and a free-text provenance note. Desktop-local single-user truth with no review gate: what the table holds is what the projection folds in, and removing a row withdraws the print (the projection's per-print recycle soft-deletes its fact rows). The projection synthesizes a commit as a print row whose PK `source` is `manual` — a provenance tag on derived data, not authority data. A committed surface is self-contained (MTGCH never attaches to it), it never feeds the official standard row chain, and the table has no cloud or sync plans. A position whose card has no scryfall oracle to anchor to is out of the commit path's scope (that is whole-card completion, a separate effort).

### format keyword (赛制关键词)
The magic announcement item's `format` accepts a literal formatId or a configured umbrella keyword. `#name` filters the shared `#name` target list to formats alive on the original event date. `@name` uses that same target list but applies pre-birth history at each later format's birthday. The keyword definition is stored once under `#name`; the prefix selects the time behavior. Both paths still honor each target's birthday/deathdate window.

### banlist clone (禁排表复制)
An authored Magic `card_change` whose `cardId` is `#{clone:a,b}` copies the current banlist entries of source formats `a` and `b` into its target format during apply replay. The source list is a snapshot at that announcement item; an existing target entry is retained. A card present in multiple sources is copied once when its source status and score agree; conflicting cards are skipped. When the same announcement explicitly gives a card a status in the target format, that explicit change wins regardless of item order. Optional item status and score override copied values after source comparison. The item projection contains each copied card's resulting status, effective date, optional score, and all actual source formats.

### prevVersion (对比版本)
The magic announcement's date-based comparison version — the card version an item's change is measured against. A date string, because magic card versions are dates rather than build numbers. Empty resolves to the latest card version before the effective date. The announcement-level value is the default; an item-level value overrides it.

### card_split (卡牌分裂) / card_merge (卡牌合并)
The magic change types expressing alchemy rebalance lineage. A paper card and its alchemy rebalance are two separate cards; `card_split` records the derived card's birth — cardId is the derived card, relatedCards carries the origin card, and the derived card's content baseline is taken from the origin. `card_merge` records the derived card's content being restored to the origin card's current content — the comparison base crosses cards, pointing at the origin. The derived card continues to exist after a merge.

### group sentinel (分组哨兵)
A `#`-prefixed sentinel cardId (e.g. `#conspiracy`) on a magic card_change item. The applier expands it into per-card results via the group's card rules — fixed card lists for ante / offensive / unfinity, queries for conspiracy cards and for legendary cards printed before 1995-11-01, with pauper eligibility decided by print rarity. The authored item stays a single display entry (hearthstone-style grouping); the expansion lands as projected cards in the item's projection. Each projected card carries its own effective date: a card already in the format is banned at the item's effective date; a card entering the format later is banned at its entry date. A group rule stops at the next group change's effective date (exclusive), and an explicit card change supersedes an older deferred group result, so later entries cannot revive a lifted restriction.

### apply (应用)
The magic derivation that rebuilds everything derivable from the announcement stream: seed each format's set rotation from set release data, replay every announcement chronologically with format-keyword expansion, and write the resulting sets, banlist, and every item's projection back. Full replay with no intermediate fact tables; rerunning it from scratch is always the recovery path. It is the only producer of item projections for magic.

## Documents (文章与文档)

### document revision (文章修订)
An immutable saved content state produced by an explicit save or import/generation. A revision can remain unpublished; its presence does not make it a public release.

### document release (正式版本)
An intentional published edition of a document, identifying its source content and associated language content. It is distinct from the intermediate revisions used to prepare or correct that content.

### document translation (文档翻译)
A document's target-language rendition whose text corresponds to specific source nodes. Its saved revisions can change while its public version identity follows the source release.

### document node (文档节点)
A separately addressable unit of document structure or text used for translation correspondence, section references, and content comparison. A displayed rule number can change without changing the node's identity.

### rule statistics (规则统计)
Measurements of a rule revision's own saved text and structure, distinct from the byte size of its downloadable source files. A complete game symbol counts as one character. A translation's statistics exclude source-language text displayed as a fallback; rule-specific classifications need not apply to every rulebook.

## Yu-Gi-Oh! (游戏王)

### separate game variant (独立游戏变体)
Rush Duel and Duel Links belong to separate game variants, with card models distinct from the shared OCG/TCG card model.

### card name variant (卡名变体)
A name for the same Yu-Gi-Oh! card in the same language from a distinct translation source. NW, CNOCG community translations, and Master Duel translations can each provide an alternative Chinese name. It is not a localization record for search and is not searched.

### localization record (本地化记录)
One translation source's record for one Yu-Gi-Oh! card in one locale, carrying that source's name, type line, and text fields. A localization record is the witness for Yu-Gi-Oh! search conditions on name, text, pendulum text, and language: localization conditions in one query branch must be satisfied by the same record, and records from different sources are never merged.

### official Simplified Chinese localization (官方简中本地化)
The official Simplified Chinese translation of a card's name and text. The game's Chinese card database provides official translations separately from the CNOCG community translations.

### card code (卡牌码)
The canonical decimal ID of a Yu-Gi-Oh! card, supplied by YGOPRO for ordinary cards and BabelCDB for Skills, subject to reviewed corrections. A card code can be a printed password or a simulator code.

### rules namesake (规则同名卡)
A distinct card that shares a name with another card under the game rules. A shared rules name does not imply a shared Konami CID or card code.

### card password (八位卡密)
The 8-digit decimal code associated with a Yu-Gi-Oh! card, stored as a fixed-width string. It is an external fact, unique when present and absent when the source value is 0 or out of range. It is not the card's identity.

### primary image (主卡图)
The single default YGOPRO card image associated with a card password. A card without a card password can have no primary image.

### card soft delete and restoration (卡牌软删除与恢复)
A card that disappears from the source is retired rather than deleted; if it reappears later it is restored to the same internal id and facts. Deletion is therefore a fact on the row, and product queries hide deleted cards.

### pack (卡包) / packId
A Yu-Gi-Oh! release grouping shown in the pack list. Its identity and route key is the upstream packId; the printed pack code (for example `BETB`) is not unique within a region and can never serve as an identifier. Pack data is repo-fixed and independent of the card import pipeline.

### pack region (卡包分区)
The two partitions of the pack list, OCG and TCG. The displayed pack name follows the region: OCG uses the Japanese name, TCG the English name. This is a display and source partition, not a gameplay legality format.

### unrestricted card (无限制卡牌)
A card with no special restriction in a format. In Genesys and Trinity this means the card costs zero points, including after a Trinity ban is lifted.

## Shadowverse (影之诗)

### Evolve (进化对决)
The physical TCG product line of Shadowverse, distinct from Beyond, the digital card game. The two are separate datasets that share the `shadowverse` schema namespace: Evolve identity is the printed card number, English prints carry an `EN` suffix, and its tables are `evolve_`-prefixed.

## Pokémon TCG (实体宝可梦卡牌)

### Card (卡牌)
A Pokémon, Trainer, or Energy card with a shared rules identity across languages, artwork, and reprints. Official errata apply to the same Card across all affected prints, while distinct cards can share a name.

### cardId (卡牌标识)
The public identifier of a Card across its prints. An official English name that replaces a provisional name can change the identifier without changing the Card.

### Print (印刷版本)
A specific language printing of a Card in a set. Alternate artwork, stamps, first-edition marks, and printed text corrections distinguish Prints even when the collector number stays the same.

### piece (分体) / piece position (拼合位置)
Each half of a LEGEND or quarter of a V-UNION is a separate Print with its own collector number and position in the assembled image. All pieces of the assembled Card share one cardId.

### finish (工艺)
A surface treatment of a Print, such as reverse holo or Master Ball holo. Different finishes of one Print may have different images.

### illustration (插画)
Artwork shared by one or more Prints. Shared artwork alone does not establish Card identity.

### standard text (标准文本)
The wording of a Card’s current rules in a given language. The Japanese standard text serves as the original text.

### printed text (印刷文本)
The wording on a specific Print, including any wording superseded by errata.

### counterpart (对应印刷)
A designated Print of the same Card in a target language, viewed from a particular source Print. The correspondence can be one-way.

### play group (重印组)
A CardCorpus grouping of reprints that share a rules identity. For a Card printed in pieces, a play group can cover just one piece across reprints. A member marked `unread` belongs to the group even though its text still needs verification.

### same-card subgroup (同卡子组)
The Prints within a CardCorpus illustration that CardCorpus identifies as belonging to the same Card. One illustration may contain several such subgroups.

### Set (系列)
A collection of Prints that share a release and collector numbering scheme across one or more languages. A separately organized release with its own numbering scheme is a distinct Set.

### Booster (补充包)
A pack associated with a Set, defined by its possible contents and how they are selected.

### Species (宝可梦物种)
A Pokémon species identified by its National Pokédex number, shared by all its forms. Species and forms are associated with individual Prints and can vary across the Prints of a Card.

### attack (招式) / ability (特性)
An entry in a Card’s ordered list of attacks or abilities. Each entry belongs to its Card, even when another Card uses the same name.
