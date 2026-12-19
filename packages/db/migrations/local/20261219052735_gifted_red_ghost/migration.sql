CREATE TABLE "pokemon_data"."card_content_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"source_set_id" text NOT NULL,
	"source_card_id" text NOT NULL,
	"field" text NOT NULL,
	"value" jsonb NOT NULL,
	"basis" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_content_corrections_source_set_id_nonempty_chk" CHECK (length("source_set_id") > 0),
	CONSTRAINT "card_content_corrections_source_card_id_nonempty_chk" CHECK (length("source_card_id") > 0),
	CONSTRAINT "card_content_corrections_field_nonempty_chk" CHECK (length("field") > 0),
	CONSTRAINT "card_content_corrections_basis_nonempty_chk" CHECK (length(btrim("basis")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "card_content_corrections_target_field_uq" ON "pokemon_data"."card_content_corrections" ("source_set_id","source_card_id","field");--> statement-breakpoint
CREATE INDEX "card_content_corrections_enabled_idx" ON "pokemon_data"."card_content_corrections" ("enabled");--> statement-breakpoint
CREATE INDEX "card_content_corrections_source_idx" ON "pokemon_data"."card_content_corrections" ("source_set_id","source_card_id");