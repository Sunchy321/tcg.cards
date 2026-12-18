CREATE TYPE "pokemon"."card_kind" AS ENUM('pokemon', 'trainer', 'energy');--> statement-breakpoint
CREATE TYPE "pokemon"."locale" AS ENUM('en', 'ja', 'zhs', 'zht', 'ko', 'th', 'id', 'fr', 'de', 'it', 'es', 'pt', 'mx', 'nl', 'ru', 'pl');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_projection_run_status" AS ENUM('completed', 'failed');--> statement-breakpoint
CREATE TABLE "pokemon"."cards" (
	"card_id" text PRIMARY KEY,
	"ambit" "ambit" DEFAULT 'full'::"ambit" NOT NULL,
	"kind" "pokemon"."card_kind" NOT NULL,
	"subtype" text,
	"markers" text[] DEFAULT '{}'::text[] NOT NULL,
	"stage" text,
	"level" integer,
	"hp" integer,
	"types" text[] DEFAULT '{}'::text[] NOT NULL,
	"abilities" jsonb DEFAULT '[]' NOT NULL,
	"attacks" jsonb DEFAULT '[]' NOT NULL,
	"weakness" jsonb DEFAULT '[]' NOT NULL,
	"resistance" jsonb DEFAULT '[]' NOT NULL,
	"retreat" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "cards_hp_nonnegative_chk" CHECK ("hp" is null or "hp" >= 0),
	CONSTRAINT "cards_retreat_nonnegative_chk" CHECK ("retreat" is null or "retreat" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."card_localizations" (
	"card_id" text,
	"locale" "pokemon"."locale",
	"name" text NOT NULL,
	"ruby_name" text,
	"evolves_from" text,
	"abilities" jsonb DEFAULT '[]' NOT NULL,
	"attacks" jsonb DEFAULT '[]' NOT NULL,
	"effect" text[] DEFAULT '{}'::text[] NOT NULL,
	"rules" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "card_localizations_pkey" PRIMARY KEY("card_id","locale")
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_identity_allocations" (
	"card_id" text PRIMARY KEY,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"hash_input" text NOT NULL,
	"representative_set_id" text NOT NULL,
	"representative_card_id" text NOT NULL,
	"source_keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_identity_allocations_kind_chk" CHECK ("kind" in ('pokemon', 'trainer', 'energy')),
	CONSTRAINT "card_identity_allocations_card_id_nonempty_chk" CHECK (length("card_id") > 0),
	CONSTRAINT "card_identity_allocations_slug_nonempty_chk" CHECK (length("slug") > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_projection_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"task_run_id" uuid NOT NULL,
	"dry_run" boolean DEFAULT false NOT NULL,
	"status" "pokemon_data"."card_projection_run_status" NOT NULL,
	"result" jsonb,
	"error" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"total_ms" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "card_projection_runs_total_ms_nonnegative_chk" CHECK ("total_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_source_mappings" (
	"source_set_id" text,
	"source_card_id" text,
	"card_id" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_source_mappings_pkey" PRIMARY KEY("source_set_id","source_card_id"),
	CONSTRAINT "card_source_mappings_source_set_id_nonempty_chk" CHECK (length("source_set_id") > 0),
	CONSTRAINT "card_source_mappings_source_card_id_nonempty_chk" CHECK (length("source_card_id") > 0),
	CONSTRAINT "card_source_mappings_card_id_nonempty_chk" CHECK (length("card_id") > 0)
);
--> statement-breakpoint
CREATE INDEX "cards_kind_idx" ON "pokemon"."cards" ("kind");--> statement-breakpoint
CREATE INDEX "cards_deleted_at_idx" ON "pokemon"."cards" ("deleted_at");--> statement-breakpoint
CREATE INDEX "card_localizations_locale_name_idx" ON "pokemon"."card_localizations" ("locale","name");--> statement-breakpoint
CREATE INDEX "card_localizations_deleted_at_idx" ON "pokemon"."card_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "card_identity_allocations_slug_idx" ON "pokemon_data"."card_identity_allocations" ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "card_projection_runs_task_run_id_uq" ON "pokemon_data"."card_projection_runs" ("task_run_id");--> statement-breakpoint
CREATE INDEX "card_projection_runs_finished_at_idx" ON "pokemon_data"."card_projection_runs" ("finished_at");--> statement-breakpoint
CREATE INDEX "card_source_mappings_card_id_idx" ON "pokemon_data"."card_source_mappings" ("card_id");--> statement-breakpoint
ALTER TABLE "pokemon"."card_localizations" ADD CONSTRAINT "card_localizations_card_id_cards_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "pokemon"."cards"("card_id") ON DELETE CASCADE;