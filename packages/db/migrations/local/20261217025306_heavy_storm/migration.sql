CREATE SCHEMA "pokemon_app";
--> statement-breakpoint
CREATE SCHEMA "pokemon_data";
--> statement-breakpoint
CREATE SCHEMA "pokemon";
--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_corpus_change_type" AS ENUM('inserted', 'updated', 'deleted');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_corpus_import_status" AS ENUM('completed', 'failed', 'skipped', 'not_run');--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"import_id" uuid NOT NULL,
	"table_name" text NOT NULL,
	"source_key" jsonb NOT NULL,
	"change_type" "pokemon_data"."card_corpus_change_type" NOT NULL,
	"before_hash" text,
	"after_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cardcorpus_changes_before_hash_format_chk" CHECK ("before_hash" is null or "before_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "cardcorpus_changes_after_hash_format_chk" CHECK ("after_hash" is null or "after_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "cardcorpus_changes_hash_presence_chk" CHECK (("change_type" = 'inserted' and "before_hash" is null and "after_hash" is not null)
      or ("change_type" = 'updated' and "before_hash" is not null and "after_hash" is not null)
      or ("change_type" = 'deleted' and "before_hash" is not null and "after_hash" is null))
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"task_run_id" uuid NOT NULL,
	"table_name" text NOT NULL,
	"commit" text NOT NULL,
	"structure_version" text NOT NULL,
	"importer_version" text NOT NULL,
	"dry_run" boolean DEFAULT false NOT NULL,
	"status" "pokemon_data"."card_corpus_import_status" DEFAULT 'not_run'::"pokemon_data"."card_corpus_import_status" NOT NULL,
	"inserted_count" integer DEFAULT 0 NOT NULL,
	"updated_count" integer DEFAULT 0 NOT NULL,
	"deleted_count" integer DEFAULT 0 NOT NULL,
	"unchanged_count" integer DEFAULT 0 NOT NULL,
	"diagnostics" jsonb DEFAULT '[]' NOT NULL,
	"error" text,
	"file_count" integer DEFAULT 0 NOT NULL,
	"byte_count" bigint DEFAULT 0 NOT NULL,
	"parse_ms" integer DEFAULT 0 NOT NULL,
	"stage_ms" integer DEFAULT 0 NOT NULL,
	"merge_ms" integer DEFAULT 0 NOT NULL,
	"total_ms" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "cardcorpus_imports_inserted_count_nonnegative_chk" CHECK ("inserted_count" >= 0),
	CONSTRAINT "cardcorpus_imports_updated_count_nonnegative_chk" CHECK ("updated_count" >= 0),
	CONSTRAINT "cardcorpus_imports_deleted_count_nonnegative_chk" CHECK ("deleted_count" >= 0),
	CONSTRAINT "cardcorpus_imports_unchanged_count_nonnegative_chk" CHECK ("unchanged_count" >= 0),
	CONSTRAINT "cardcorpus_imports_file_count_nonnegative_chk" CHECK ("file_count" >= 0),
	CONSTRAINT "cardcorpus_imports_byte_count_nonnegative_chk" CHECK ("byte_count" >= 0),
	CONSTRAINT "cardcorpus_imports_parse_ms_nonnegative_chk" CHECK ("parse_ms" >= 0),
	CONSTRAINT "cardcorpus_imports_stage_ms_nonnegative_chk" CHECK ("stage_ms" >= 0),
	CONSTRAINT "cardcorpus_imports_merge_ms_nonnegative_chk" CHECK ("merge_ms" >= 0),
	CONSTRAINT "cardcorpus_imports_total_ms_nonnegative_chk" CHECK ("total_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_metadata" (
	"kind" text PRIMARY KEY,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_metadata_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX "cardcorpus_changes_import_idx" ON "pokemon_data"."cardcorpus_changes" ("import_id");--> statement-breakpoint
CREATE INDEX "cardcorpus_changes_table_source_key_idx" ON "pokemon_data"."cardcorpus_changes" ("table_name","source_key");--> statement-breakpoint
CREATE UNIQUE INDEX "cardcorpus_imports_task_run_table_uq" ON "pokemon_data"."cardcorpus_imports" ("task_run_id","table_name");--> statement-breakpoint
CREATE INDEX "cardcorpus_imports_table_success_idx" ON "pokemon_data"."cardcorpus_imports" ("table_name","status","dry_run","finished_at");--> statement-breakpoint
ALTER TABLE "pokemon_data"."cardcorpus_changes" ADD CONSTRAINT "cardcorpus_changes_import_id_cardcorpus_imports_id_fkey" FOREIGN KEY ("import_id") REFERENCES "pokemon_data"."cardcorpus_imports"("id");