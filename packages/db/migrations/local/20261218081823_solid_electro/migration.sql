CREATE TABLE "pokemon"."prints" (
	"card_id" text,
	"set" text,
	"number" text,
	"lang" "pokemon"."locale",
	"release_date" text,
	"rarity" text,
	"regulation_mark" text,
	"stamp" text,
	"edition" text,
	"edition_mark" text,
	"material" text,
	"error_state" text,
	"serial_code" text,
	"print_run" text,
	"e_reader_strip" text,
	"artists" text[] DEFAULT '{}'::text[] NOT NULL,
	"illustration_id" text,
	"species" jsonb DEFAULT '[]' NOT NULL,
	"printed_text" jsonb,
	"counterparts" jsonb DEFAULT '[]' NOT NULL,
	"finishes" text[] DEFAULT '{}'::text[] NOT NULL,
	"image" text,
	"finish_images" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "prints_pkey" PRIMARY KEY("card_id","set","number","lang"),
	CONSTRAINT "prints_number_nonempty_chk" CHECK (length("number") > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_rule_conflicts" (
	"card_id" text,
	"field" text,
	"chosen_value" jsonb,
	"chosen_source" jsonb NOT NULL,
	"conflicting_values" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "card_rule_conflicts_pkey" PRIMARY KEY("card_id","field"),
	CONSTRAINT "card_rule_conflicts_card_id_nonempty_chk" CHECK (length("card_id") > 0),
	CONSTRAINT "card_rule_conflicts_field_nonempty_chk" CHECK (length("field") > 0)
);
--> statement-breakpoint
CREATE INDEX "prints_card_id_idx" ON "pokemon"."prints" ("card_id");--> statement-breakpoint
CREATE INDEX "prints_set_idx" ON "pokemon"."prints" ("set");--> statement-breakpoint
CREATE INDEX "prints_deleted_at_idx" ON "pokemon"."prints" ("deleted_at");--> statement-breakpoint
CREATE INDEX "card_rule_conflicts_field_idx" ON "pokemon_data"."card_rule_conflicts" ("field");--> statement-breakpoint
CREATE INDEX "card_rule_conflicts_deleted_at_idx" ON "pokemon_data"."card_rule_conflicts" ("deleted_at");--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD CONSTRAINT "prints_card_id_cards_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "pokemon"."cards"("card_id") ON DELETE CASCADE;