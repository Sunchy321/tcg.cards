# Project Architecture

## Purpose

This document defines the high-level runtime and data ownership model of the project.

It is intentionally architecture-first instead of implementation-first. Specific modules may still be in transition, but new work should follow the boundaries described here.

## Runtime Shapes

The workspace mainly uses three runtime shapes for client-facing or interface-facing applications:

- `site-*`
  Website deployments for end users.
- `app-*`
  Installable applications, currently including the desktop app.
- `service-*`
  Backend API or control-plane services exposed to other runtimes.

Each runtime shape may expose different capabilities, but they must not blur data ownership.

New application names under `apps/` should follow these prefixes when they fit one of these primary runtime shapes. Special-purpose operational runtimes may keep descriptive names when they are primarily scheduled job runners instead of backend interfaces.

## Applications

The `apps/` workspace currently contains these project-level applications:

- `app-console-desktop`
  Electron desktop admin console and the primary local runtime for heavy domain-data workflows. It has replaced the former Tauri implementation. Local management does not require a remote login; remote database access and publishing authentication are handled by the desktop app's current settings and task flows.
- `app-console-mobile` (planned)
  Lightweight mobile management client. It is intended to cover a management tier similar to `site-console`, but run on mobile devices instead of the web. It may also support selected lightweight management capabilities that are not practical in a browser.
- `app-desktop` (planned)
  User-facing installable desktop app (Windows/macOS), built on Electron. It shares its business code with `app-mobile` and is a query client for end users, not a management runtime.
- `app-mobile` (planned)
  User-facing installable mobile app (iOS/Android), built on Capacitor. It shares its business code with `app-desktop` and is a query client for end users, not a management runtime.
- `service-app` (planned)
  Backend query service for the user-facing apps: anonymous public card queries over the same remote game data the game sites serve, plus first-party authenticated user state such as user config sync. It is distinct from `service-api` (third-party, key-authenticated) and `service-console-api` (management clients).
- `service-console-api`
  Backend API surface for app-shaped management clients. It provides the remote backend interface used by installable management applications.
- `site-console`
  Web-based admin console. It is a restricted remote management surface and should not be treated as the execution authority for heavy domain-data workflows or as a substitute for desktop-only local capabilities.
- `site-{game}`
  User-facing website for one game. Current instances include `site-hearthstone` and `site-magic`.
- `site-main`
  Main website and navigation entry point for the project.
- `watcher`
  Operational runtime for scheduled checks and notifications. It intentionally keeps a descriptive name because its primary role is scheduled monitoring and automation rather than serving as a backend API for websites or apps. It currently focuses on change detection and reminders, and may later include scheduled data update workflows.

## Management Runtime Relationship

The management-facing runtimes do not share the same authority level, but they may still reuse the same backend code layers.

- `site-console`
  Web-based remote management surface. It should stay within the restricted web capability tier and expose its lower-capability remote router in-process, because the website deployment should avoid cross-service requests for its own management traffic.
- `app-console-mobile` (planned)
  Mobile management client intended to sit above `site-console` and below desktop in overall capability. Its final exposed capability does not need to equal the full router currently hosted by `service-console-api`.
- `service-console-api`
  Remote backend API surface for app-shaped management clients. It reuses the same management backend code layers where appropriate, exposes a higher-capability remote router than `site-console`, and exists as a separate service because app-shaped clients cannot avoid remote service requests in the same way that `site-console` can.
- `app-console-desktop`
  Full management runtime. Its capability is not defined only by remote routers because it also owns desktop-local capabilities such as local repositories, local PostgreSQL, and full local data workflows. Some desktop operations may also read or write remote databases through direct connections instead of going through `service-console-api`.

Capability should therefore be described at the runtime level, not only at the router level.

For remote router exposure, the current intended ordering is `site-console` < `service-console-api`.

Desktop sits above that remote-router ordering because it also owns local-only capabilities and some direct remote-database operations that do not enter the remote router surface. It may also use a narrowly scoped authenticated, read-only `site-console` call to list cloud Magic rule files; this does not create a general remote API client or change the direct-database publication path. See [ADR-0021](adr/0021-desktop-publish-authorization.md).

`service-console-api` may host the full desktop-oriented router surface internally, but that does not imply every app-shaped client should receive every exposed capability.

## Packages

Desktop settings are owned by the main process and persisted with `electron-store`; credentials use Electron `safeStorage`. The renderer accesses validated settings through the restricted preload bridge. Advanced JSON exposes ordinary configuration only. Running tasks retain their startup configuration snapshot.

Desktop development and Electron entry builds are integrated through the community `nuxt-electron` module, based on its generated quick-start template. Nuxt owns the renderer build and Forge packages the application; application-specific process and IPC responsibilities remain explicit.

The Electron desktop renderer reuses the shared Nuxt console shell through a restricted preload bridge. Its main process owns windows and application lifecycle. One long-lived Electron `utilityProcess` owns local task scheduling and task state; it runs task definitions in Node.js Worker threads. The persistent local PostgreSQL task tables are the source of task identity and history, while renderer pages query and subscribe to the task host. Production desktop execution must not depend on a separately started Bun HTTP service. PostgreSQL, Git, data repositories, and existing external tools remain externally managed. The existing Bun workspace package manager and tests are outside this runtime replacement. See [ADR-0019](adr/0019-electron-replaces-tauri-console.md) and [ADR-0020](adr/0020-electron-task-host.md).

The `packages/` workspace contains shared building blocks used across multiple applications:

- `auth`
  Shared authentication integration, including console auth client creation, role helpers, and server-side auth setup.
- `console-api`
  Shared management API surface and related domain-side backend logic exposed to console clients.
- `console-core`
  Shared console-level primitives such as error handling and layout metadata.
- `console-platform`
  Platform abstraction layer for console clients, including API access, router integration, session handling, storage, toast integration, and capability interfaces.
- `console-shell`
  Shared Nuxt shell for management applications, including reusable admin pages, routing structure, and console-facing UI composition.
- `db`
  Database schema definitions, schema-source layout, and migration tooling for the local and remote deployment tracks plus their shared schema sources.
- `eslint-config-custom`
  Shared lint configuration used across the workspace.
- `model`
  Declarative domain models, all Zod validation schemas (including schemas with callbacks), and typed contracts for game data and management APIs. It contains no standalone runtime function definitions.
- `search`
  Shared DSL parsing and game-owned command semantics, resolved into a database-independent query tree with static target coverage planning. Storage adapters own execution; the PostgreSQL adapter retains the existing game command handlers as its exact compatibility path.
- `shared`
  Reusable standalone runtime functions shared across workspace packages, alongside common constants and utility definitions. Zod schema definitions remain in `model`, including definitions with callbacks.
- `tsconfig`
  Shared TypeScript configuration presets for the workspace.
- `ui`
  Shared UI layer and reusable Nuxt UI-based components or presentation modules.

## Data Ownership Dimensions

The database layout uses two independent dimensions.

The first dimension describes schema source and deployment track:

- `shared`
  Shared schema source for tables that are included in both local and remote tracks. It is not an independently deployed migration track.
- `local`
  Desktop-local deployment track for build state, import state, caches, and local processing metadata.
- `remote`
  Remote deployment track for service state, app-facing control-plane data, and deployment-specific records.

The second dimension describes the business namespace intent for each game:

- `{game}`
  Shared domain facts.
- `{game}_data`
  Import-side facts, build-side facts, and other system-side data that should not be treated as exportable shared domain data or user-facing app state.
- `{game}_app`
  User-facing application state.

Within this first dimension, only `local` and `remote` are deployment tracks. `shared` only describes where shared schema definitions live before they are included into those tracks.

These dimensions are orthogonal and must not be collapsed into one classification.

A schema track answers where a workflow is stored and migrated. A game namespace answers what kind of fact a table represents.

That means a local or remote track may include `{game}` and `{game}_data` tables. In normal cases, `{game}_app` belongs to remote application workflows rather than local desktop workflows, but any exception must be explicit and justified by the workflow.

When placing a table, decide both dimensions explicitly instead of assuming that one dimension implies the other.

## Authority Model

The desktop app is the execution authority for heavy domain-data workflows.

That means:

- desktop owns the most complete local runtime context
- desktop can access local repositories and local PostgreSQL
- desktop is allowed to run bulk import, heavy import, and other heavy domain-data workflows
- remote is not the default execution authority for heavy domain-data workflows

Remote runtimes are limited replicas, publication targets, or restricted management surfaces.

A remote workflow may own a subset of fields or records, but that ownership must be explicit. Remote must not be treated as universally authoritative just because it is centrally deployed.

Capability intent should be read in three layers:

- heavy domain-data workflows
  Desktop is the only intended execution surface for workflows that depend on local repositories, local PostgreSQL build state, bulk import, heavy import, or heavy projection.
- lightweight domain-data editing
  Web, mobile, and desktop management runtimes may all expose lightweight editing capability, subject to their intended remote-interface tier and runtime workflow constraints.
- non-domain management workflows
  Management features that do not define or transform domain data, such as user-management style workflows, are not desktop-exclusive by default and may be shared across management runtimes.

Desktop publication through manually configured database connection strings does not require Console login or account admission. The credential source selects this behavior independently of game and environment names; database privileges and existing publication checks still apply. Account-based temporary database credentials remain a separate design effort.

## Current Explicit Remote-Owned Scope

The current project-level remote-owned scope is intentionally limited to categories whose primary runtime context lives in remote infrastructure:

- remote auth, account, session, and API credential state used by remote-facing applications and management clients
- `{game}_app` state created through remote application workflows, including user-created content, user interaction state, and remote review decisions
- remote operational `{game}_data` that depends on hosted infrastructure rather than desktop-local build execution, such as knowledge indexing state, embedding state, hosted asset metadata, and similar remote processing records
- deployment-specific control-plane records that only exist to operate remote runtimes

These remote-owned categories may reference shared domain data or desktop-produced data, but they must not silently overwrite desktop-owned build truth, import truth, or local processing truth.

## Game Data Architecture

Desktop-local execution is the default target shape for game data workflows.

The intended steady-state shape is:

1. desktop reads and prepares local game source data
2. desktop writes build and import state into local PostgreSQL
3. desktop runs local processing
4. desktop synchronizes selected facts to remote when needed

This means the local database is the build authority for game data workflows.

Remote should not remain the primary execution surface for local build truth, local import truth, or local processing truth unless a specific workflow is explicitly designed otherwise.

### Card availability results

Magic, Hearthstone, and Yu-Gi-Oh! card `legalities`, plus Magic print `legalities`, use one JSON value shape: a string for an overall state or an object keyed by format ID for format-specific states. Consumers must interpret a string as applying overall and handle either shape in card display, search, and deck checks. The desktop-owned legality rules produce these derived values; publishing carries them to user-facing runtimes.

## Local/Remote Sync Strategy

Local and remote are separate databases, so multi-end editing is fundamentally a synchronization and merge problem rather than a single-writer problem.

Each management runtime may perform edits within its allowed capability range.

In practice, desktop usually produces more domain-data changes because bulk import and heavy import run there.

When the same dataset may be edited from both sides, the workflow must define merge behavior explicitly, such as timestamp-based precedence, field-level ownership, or another deterministic policy.

The default design goal is to avoid treating generic full-row last-write-wins as an implicit global rule.

When one dataset mixes manually curated fields with build-generated or import-generated fields, the responsibilities should be separated instead of forcing one undifferentiated synchronization rule across the whole row.

## Sync Direction Principles

Synchronization must follow authority, not convenience.

Default rule for desktop-led domain-data workflows:

- desktop -> remote is the primary direction

Remote -> desktop is allowed only when all of the following are true:

- the remote-owned subset is explicitly defined
- the returned fields do not overwrite desktop-owned truth
- the sync behavior is explainable to users and developers

The system should avoid generic bidirectional full-row merges.

This default direction does not override explicitly remote-owned categories. When a workflow is defined as remote-owned, its sync behavior should follow that ownership definition instead of being forced back into a desktop-led pattern.

## Current Architectural Rule

When a game workflow depends on local repositories, local files, or local PostgreSQL build state, desktop should be treated as the execution authority unless there is a clear reason not to.

When a table mixes manually maintained fields with build-generated or import-generated fields, split the responsibilities instead of relying on ambiguous merge ownership.

## Series Display Choices and Publishing

Data-maintenance records belong in `{game}_data`, including manually maintained shared choices; manual editing alone does not make a record application-user state.

Magic series metadata and booster composition are built locally and published as static domain data. Each booster product occupies one row identified by series and booster code, with its complete pack and sheet composition stored as typed JSONB. Imports replace all booster products of a series atomically; publishing and read interfaces use that same complete structure. Shared series display choices are maintenance data in `magic_data`; imports preserve that authority and materialize the chosen values into the exportable series rows. Only those derived display values are published, alongside series names and complete booster composition. Remote sites do not read the local choice table, and the domain schema has no dependency on it.

## Static and User Content Serving

Within each game, static documents and decks are built in local `{game}` tables and explicitly published into remote `{game}_app` serving tables that also contain user-created content. Local contains no user data, user foreign keys, or user-operation records. Import configuration, execution state, and build metadata remain local `{game}_data`; public reads do not depend on those records. Common rendering does not introduce cross-game content storage.

The remote table namespace does not transfer ownership of static-origin rows to remote workflows. Explicit origin and stable publication identity delimit the publisher's write set; user-origin content and user operations remain remote-owned. The content contracts are shared, but physical local and remote schemas need not be identical. No second remote static content table is required. This serving pattern is specific to these content workflows, not a change to unrelated domain-table publication.

Documents distinguish saved revisions from public releases. Translations reference exact source revision nodes and follow the source release sequence. Node text is authoritative for full-text search; typed markers carry formatting and references, and game symbols remain literal text. The accepted target model and its implementation boundaries are recorded in [ADR-0018](adr/0018-documents-unify-remote-content-with-node-based-translations.md).

A manual CR reimport can repair parsing of the same retained source file directly in its public source revision, without adding an editing revision. The static publication path supports the same transactional node replacement. Existing translation or comparison dependencies block replacement, and the retained original bytes, revision identity and authored metadata remain unchanged.

Rule content statistics are derived revision metadata and travel through the same publication path as content. Metadata-only backfills do not replace immutable text or alter translation and comparison references. Each language's statistics describe its own saved text. service-api reads published rule identities, releases, and metadata from the remote serving tables, without depending on local import state or source files on the desktop.

Published original-file descriptors contain R2 object keys and byte integrity information, not deployment-specific download URLs. Sites and service-api resolve each key against their own asset base URL at read time. The existing asset store owns file delivery; document publication carries descriptors without uploading or rewriting the original bytes. Source URLs describe provenance separately from the download addresses generated by each application.

Adjacent formal document relations are derived data: local `magic_data` prepares static-source relations explicitly, and owners prepare user-article relations in remote `magic_app`. After static content commits, publishing transports the relations already stored locally to remote `magic_app` in a separate best-effort transaction. Publishing neither computes nor validates relation readiness, so unavailable relations never prevent the body from publishing. Preparation remains separate from import and reader requests. Item history validates the formal publication sequence, source content/structure fingerprints, and matching algorithm version before selecting related nodes. Unprepared or outdated relations fail the dependent history read; ordinary reading has no relation-readiness gate. These derived relations are separate from retained comparison and review evidence.

Hearthstone date badges read one validated asset snapshot containing the patch, series, and in-game year timelines. The desktop reference publisher generates the snapshot from local patches, series, and years, including their imported names and writes it to the configured resource CDN target. The site reads the same object through its asset base URL. Hearthstone years are exportable game-domain records in the shared schema. Series link to their year. Badge reads use the snapshot without querying the reference tables. See the [Hearthstone timeline workflow](hearthstone/timeline.md).

## Latest Hearthstone Search Serving

Hearthstone search projections are exportable `hearthstone` domain data, defined in the shared schema source for local and remote. Desktop derives the latest-only card and localization layers from the global maximum patch build; the existing publisher transports those rows through its baseline and batch workflow. Search projections never depend on import or application schemas. Full rebuilds update both local layers in one transaction; the matching manifest carries the build number rather than repeating historical membership arrays in search rows.

The site's separate `essential` search endpoint returns list fields directly from a complete, version-matched projection, including localized plain text, render hashes, and a small mechanic map for images. It does not read full entity details after an exact accelerated search. The original `basic` endpoint retains its full result shape; detail pages read complete domain data independently. Uncovered requests, including hashtags and faction predicates, use the original PostgreSQL path and the essential endpoint still returns its compact contract. Missing or mismatched dataset metadata disables acceleration rather than serving an older build. Sidecar distribution and cross-storage activation are separate publication lifecycle responsibilities; the search adapter consumes explicitly loaded readiness and version metadata rather than assuming that a manifest proves the deployed tables are current.

## Yu-Gi-Oh! Search Serving

Yu-Gi-Oh! search projections are exportable `yugioh` domain data defined in the shared schema source. The desktop card projection and legality computation rebuild the card layer and per-source localization layer from domain facts, including decoded stats, `ambit`, and `legalities`, in one repeatable-read transaction. The publication metadata fingerprint covers the active card and localization projection rows and is stored as the logical data version. Card publication mirrors the active projection rows to the target database, marks the remote search publication unavailable while projection chunks are applied, and activates the remote metadata only when its fingerprint matches the local publication row. Search projection rows never depend on import or application schemas.

The site's `essential` endpoint prefers a complete version-matched D1 snapshot across all locales; default searches span every locale and source, and explicit `lang:` narrows matching. Regular expressions are planned by the shared structural analysis; proven candidates are read from the D1 snapshot and verified by the original PostgreSQL query before paging, totals, or ambit selection. The `basic` endpoint keeps its full result shape and independent card detail pages read complete domain data. Unsupported requests, an unavailable binding, or mismatched readiness/version metadata use the original PostgreSQL path. Local packages keep the shared base plus all ten locale deltas (empty for locales without data); local exact execution covers only language-scoped or card-fact queries fully answerable by the attached locale, while default cross-language queries fall back to PostgreSQL.

## Pokémon Search Serving

Pokémon search projections are exportable `pokemon` domain data defined in the shared schema source and generated only from the `pokemon` domain tables. A full rebuild replaces active card facts, same-record localizations, display candidate prints, and the normalized cost dictionary inside one repeatable-read transaction, then records the active projection fingerprint and readiness in the shared publication metadata. The desktop projection task rebuilds this projection after a formal domain projection. Publishing the projection copies active rows to the target PostgreSQL in chunks, marks that game's publication unavailable before writes, and activates the matching fingerprint and metadata afterward. Projection rows never depend on `pokemon_data` or `pokemon_app`; print-level conditions stay on the original PostgreSQL search path. Version-matched card fact, wording, and language searches execute exactly against the PostgreSQL projection, and compact list results are shaped from projected localizations and display candidate prints. The desktop D1 publication task streams the base and every locale package into one replace-in-place D1 snapshot and activates its metadata only after all rows, FTS text, and counts are complete. When the active PostgreSQL data version and release hash match that snapshot, the site serves covered card-fact, literal wording, cost, modifier, and language queries from D1 and falls back to PostgreSQL for print conditions, regex or unicode-case text cases, missing bindings, and release mismatches. The desktop exporter writes the same projection into one shared base SQLite package plus all 16 locale deltas (empty packages for languages without data) for R2 and manifest publication; the local runtime attaches the selected delta and base, validates their data version, and executes card facts or localization queries scoped to the attached locale, while cross-language, print, and version-mismatched requests use the original path. Queries with print conditions, unsupported capabilities, or mismatched publication metadata use the original PostgreSQL search path, while complete basic results keep their full contract.

## Per-game SQLite Search Sidecars

Magic, Hearthstone, Yu-Gi-Oh!, and Pokémon search projections use separate D1 databases and game-scoped bindings (`MAGIC_SEARCH_DB`, `HEARTHSTONE_SEARCH_DB`, `YUGIOH_SEARCH_DB`, and `POKEMON_SEARCH_DB`). They are search projections, not domain authorities: version-matched queries may execute exactly or provide safe candidates for PostgreSQL verification. Fully covered essential list queries return their compact fields directly from the projection; Magic full search results, Yu-Gi-Oh! basic results, and independent card detail pages continue to read PostgreSQL. Unsupported predicates, an unavailable binding, or mismatched readiness/version metadata use the existing PostgreSQL path. The ordinary relational tables are declared with Drizzle's SQLite schema API so D1 and local SQLite exports share their table definitions. FTS5 trigram virtual tables remain minimal SQLite SQL because Drizzle does not model SQLite extensions. Publication and activation remain owned by the separate search publication lifecycle.

Local search packages are a separate, read-only export of those projections, not a new data authority. Each game distributes one shared base SQLite database and locale-specific SQLite deltas. The desktop Node runtime keeps these files separate and opens the selected delta with `node:sqlite` `ATTACH`; matching data-version metadata is required before querying. It does not merge the package into a second active database. This lets locale packages reuse shared card and part data while keeping local query access responsible for attached-table and FTS routing.

Search data has three independent activation units per game: the PostgreSQL search projection with its Magic query-routing reference data, one D1 snapshot, and the R2 package group containing the base plus every locale delta. Each unit activates atomically within its own store; there is no cross-store release barrier. A D1 snapshot is eligible only when its logical data version and content release hash match the active PostgreSQL search data, otherwise the whole request uses PostgreSQL. The fixed public manifest lives at `https://data.tcg.cards/search/{game}/manifest.json`; immutable SQLite objects are addressed by SHA-256. A release hash covers the PostgreSQL projection fingerprint, every package hash, schema version, and game-specific routing metadata, while the logical data version may remain unchanged when only package content changes. Local results open current online details by stable card identity and may show the neutral notice that detail and search data can come from different updates.

The active PostgreSQL search identity is stored in one shared `public.search_publication_metadata` row per game, including Magic routing metadata. A game is marked unavailable while its projection is being applied in chunks; search requests then use the original PostgreSQL query until the completed projection fingerprint and metadata are activated together.

Regex search preserves the existing PostgreSQL text handler as its semantic authority. A shared structural analyzer can prove per-source substring equivalence or necessary conditions. Exact sidecar evaluation requires runtime evidence for the supported text semantics; unsupported syntax or failed evidence uses PostgreSQL. A sidecar candidate route reads the complete set of matching card IDs from one version-checked snapshot. PostgreSQL then evaluates the unchanged full query over those cards before selecting representatives, ambit, ordering, pagination, and totals. Candidate IDs do not replace PostgreSQL verification and are never paginated as final results. The router invokes candidate execution only when an adapter explicitly implements that verification path.

## Documentation Rule

Architecture documents under `docs/` describe stable boundaries and authority rules.

Requirement-specific design work lives in the issue tracker under `.scratch/`, which is git-ignored. The decisions that outlive it live in `CONTEXT.md` and `docs/adr/`.
