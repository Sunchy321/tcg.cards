CREATE TYPE "pokemon_data"."card_identity_drift_status" AS ENUM('pending', 'confirmed', 'superseded');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_identity_drift_type" AS ENUM('identity_input_changed', 'slug_changed', 'kind_changed', 'member_added', 'member_removed', 'members_merged', 'members_split', 'manual_decision_invalid', 'allocation_order_changed', 'short_code_collision_changed', 'missing_required_data');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_identity_history_action" AS ENUM('initial_allocation', 'manual_decision_updated', 'source_moved', 'baseline_confirmed', 'card_id_changed', 'card_removed', 'card_restored');--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_identity_baselines" (
	"card_id" text PRIMARY KEY,
	"slug" text NOT NULL,
	"kind" text NOT NULL,
	"hash_input" text NOT NULL,
	"representative_set_id" text NOT NULL,
	"representative_card_id" text NOT NULL,
	"source_keys" jsonb NOT NULL,
	"min_source_set_id" text NOT NULL,
	"min_source_card_id" text NOT NULL,
	"allocation_retry" integer DEFAULT 0 NOT NULL,
	"algorithm_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_identity_baselines_card_id_nonempty_chk" CHECK (length("card_id") > 0),
	CONSTRAINT "card_identity_baselines_slug_nonempty_chk" CHECK (length("slug") > 0),
	CONSTRAINT "card_identity_baselines_source_keys_chk" CHECK (jsonb_typeof("source_keys") = 'array' and jsonb_array_length("source_keys") > 0),
	CONSTRAINT "card_identity_baselines_retry_nonnegative_chk" CHECK ("allocation_retry" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_identity_drift_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"card_id" text,
	"type" "pokemon_data"."card_identity_drift_type" NOT NULL,
	"status" "pokemon_data"."card_identity_drift_status" DEFAULT 'pending'::"pokemon_data"."card_identity_drift_status" NOT NULL,
	"fingerprint" text NOT NULL,
	"task_run_id" uuid NOT NULL,
	"message" text NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"source_keys" jsonb DEFAULT '[]' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmation" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_identity_drift_events_fingerprint_nonempty_chk" CHECK (length("fingerprint") > 0),
	CONSTRAINT "card_identity_drift_events_message_nonempty_chk" CHECK (length("message") > 0),
	CONSTRAINT "card_identity_drift_events_source_keys_chk" CHECK (jsonb_typeof("source_keys") = 'array')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_identity_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"card_id" text NOT NULL,
	"action" "pokemon_data"."card_identity_history_action" NOT NULL,
	"task_run_id" uuid NOT NULL,
	"previous_card_id" text,
	"detail" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_identity_history_card_id_nonempty_chk" CHECK (length("card_id") > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_projection_change_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"task_run_id" uuid NOT NULL,
	"summary" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "card_identity_baselines_slug_idx" ON "pokemon_data"."card_identity_baselines" ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "card_identity_drift_events_fingerprint_uq" ON "pokemon_data"."card_identity_drift_events" ("fingerprint");--> statement-breakpoint
CREATE INDEX "card_identity_drift_events_status_idx" ON "pokemon_data"."card_identity_drift_events" ("status");--> statement-breakpoint
CREATE INDEX "card_identity_drift_events_card_id_idx" ON "pokemon_data"."card_identity_drift_events" ("card_id");--> statement-breakpoint
CREATE INDEX "card_identity_history_card_id_idx" ON "pokemon_data"."card_identity_history" ("card_id");--> statement-breakpoint
CREATE INDEX "card_identity_history_created_at_idx" ON "pokemon_data"."card_identity_history" ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "card_projection_change_history_task_run_id_uq" ON "pokemon_data"."card_projection_change_history" ("task_run_id");--> statement-breakpoint
CREATE INDEX "card_projection_change_history_created_at_idx" ON "pokemon_data"."card_projection_change_history" ("created_at");