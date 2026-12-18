CREATE TYPE "pokemon_data"."card_identity_decision_kind" AS ENUM('manual_label', 'trusted_english_name', 'assignment', 'force_merge', 'forbid_merge');--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_identity_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"kind" "pokemon_data"."card_identity_decision_kind" NOT NULL,
	"source_keys" jsonb NOT NULL,
	"value" text,
	"target_key" jsonb,
	"enabled" boolean DEFAULT true NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_identity_decisions_source_keys_nonempty_chk" CHECK (jsonb_typeof("source_keys") = 'array' and jsonb_array_length("source_keys") > 0),
	CONSTRAINT "card_identity_decisions_value_chk" CHECK (("kind" in ('manual_label', 'trusted_english_name')
      and "value" is not null
      and length(btrim("value")) > 0)
      or ("kind" not in ('manual_label', 'trusted_english_name')
      and "value" is null)),
	CONSTRAINT "card_identity_decisions_target_chk" CHECK (("kind" = 'assignment' and "target_key" is not null)
      or ("kind" in ('manual_label', 'trusted_english_name', 'forbid_merge') and "target_key" is null)
      or ("kind" = 'force_merge'))
);
--> statement-breakpoint
CREATE INDEX "card_identity_decisions_kind_idx" ON "pokemon_data"."card_identity_decisions" ("kind");--> statement-breakpoint
CREATE INDEX "card_identity_decisions_enabled_idx" ON "pokemon_data"."card_identity_decisions" ("enabled");