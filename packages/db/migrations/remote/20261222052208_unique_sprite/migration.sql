CREATE TABLE "pokemon"."search_cards" (
	"card_id" text PRIMARY KEY,
	"ambit" "ambit" NOT NULL,
	"kind" "pokemon"."card_kind" NOT NULL,
	"subtype" text,
	"markers" text[] DEFAULT '{}'::text[] NOT NULL,
	"stage" text,
	"level" integer,
	"hp" integer,
	"types" text[] DEFAULT '{}'::text[] NOT NULL,
	"retreat" integer,
	"retreat_cost" text,
	"print_langs" "pokemon"."locale"[] DEFAULT '{}'::"pokemon"."locale"[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "search_cards_hp_nonnegative_chk" CHECK ("hp" is null or "hp" >= 0),
	CONSTRAINT "search_cards_retreat_nonnegative_chk" CHECK ("retreat" is null or "retreat" >= 0),
	CONSTRAINT "search_cards_print_langs_default_chk" CHECK (array_position("print_langs", null) is null)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_attacks" (
	"card_id" text,
	"position" integer,
	"cost" text NOT NULL,
	"damage" text,
	"damage_value" integer,
	"damage_modifier" text,
	CONSTRAINT "search_card_attacks_pkey" PRIMARY KEY("card_id","position"),
	CONSTRAINT "search_card_attacks_position_nonnegative_chk" CHECK ("position" >= 0),
	CONSTRAINT "search_card_attacks_cost_nonempty_chk" CHECK (length("cost") > 0),
	CONSTRAINT "search_card_attacks_damage_value_nonnegative_chk" CHECK ("damage_value" is null or "damage_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_candidate_prints" (
	"card_id" text,
	"request_locale" "pokemon"."locale",
	"set" text NOT NULL,
	"set_code" text,
	"set_name" text,
	"number" text NOT NULL,
	"lang" "pokemon"."locale" NOT NULL,
	"rarity" text,
	"regulation_mark" text,
	"stamp" text,
	"edition" text,
	"release_date" text,
	"piece_format" "pokemon"."piece_format",
	"image_key" text,
	"image_width" integer,
	"image_height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "search_card_candidate_prints_pkey" PRIMARY KEY("card_id","request_locale"),
	CONSTRAINT "search_card_candidate_prints_number_nonempty_chk" CHECK (length("number") > 0),
	CONSTRAINT "search_card_candidate_prints_image_shape_chk" CHECK (("image_key" is null and "image_width" is null and "image_height" is null)
      or ("image_key" is not null
        and length("image_key") > 0
        and "image_width" is not null
        and "image_width" > 0
        and "image_height" is not null
        and "image_height" > 0))
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_localizations" (
	"card_id" text,
	"locale" "pokemon"."locale",
	"name" text NOT NULL,
	"ruby_name" text,
	"evolves_from" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "search_card_localizations_pkey" PRIMARY KEY("card_id","locale")
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_localization_moves" (
	"card_id" text,
	"locale" "pokemon"."locale",
	"kind" text,
	"position" integer,
	"name" text NOT NULL,
	"text" text,
	CONSTRAINT "search_card_localization_moves_pkey" PRIMARY KEY("card_id","locale","kind","position"),
	CONSTRAINT "search_card_localization_moves_kind_chk" CHECK ("kind" in ('attack', 'ability')),
	CONSTRAINT "search_card_localization_moves_position_nonnegative_chk" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_localization_texts" (
	"card_id" text,
	"locale" "pokemon"."locale",
	"kind" text,
	"position" integer,
	"label" text,
	"text" text NOT NULL,
	CONSTRAINT "search_card_localization_texts_pkey" PRIMARY KEY("card_id","locale","kind","position"),
	CONSTRAINT "search_card_localization_texts_kind_chk" CHECK ("kind" in ('effect', 'rule')),
	CONSTRAINT "search_card_localization_texts_position_nonnegative_chk" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_card_modifiers" (
	"card_id" text,
	"kind" text,
	"position" integer,
	"type" text NOT NULL,
	"value_kind" text,
	"value_text" text,
	"value_amount" integer,
	CONSTRAINT "search_card_modifiers_pkey" PRIMARY KEY("card_id","kind","position"),
	CONSTRAINT "search_card_modifiers_kind_chk" CHECK ("kind" in ('weakness', 'resistance')),
	CONSTRAINT "search_card_modifiers_position_nonnegative_chk" CHECK ("position" >= 0),
	CONSTRAINT "search_card_modifiers_type_nonempty_chk" CHECK (length("type") > 0),
	CONSTRAINT "search_card_modifiers_value_shape_chk" CHECK (("value_kind" is null and "value_amount" is null)
      or ("value_kind" in ('×', '+', '-') and "value_amount" is not null and "value_amount" >= 0))
);
--> statement-breakpoint
CREATE TABLE "pokemon"."search_costs" (
	"cost" text PRIMARY KEY,
	"tokens" text[] NOT NULL,
	"g" smallint NOT NULL,
	"r" smallint NOT NULL,
	"w" smallint NOT NULL,
	"l" smallint NOT NULL,
	"p" smallint NOT NULL,
	"f" smallint NOT NULL,
	"d" smallint NOT NULL,
	"m" smallint NOT NULL,
	"y" smallint NOT NULL,
	"n" smallint NOT NULL,
	"c" smallint NOT NULL,
	"specials" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "search_costs_counts_nonnegative_chk" CHECK ("g" >= 0 and "r" >= 0 and "w" >= 0 and "l" >= 0
      and "p" >= 0 and "f" >= 0 and "d" >= 0 and "m" >= 0
      and "y" >= 0 and "n" >= 0 and "c" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."publish_ledgers" (
	"game" text,
	"target" text,
	"target_fingerprint" text NOT NULL,
	"batch_id" uuid NOT NULL,
	"operator_user_id" text,
	"manifest_hash" text NOT NULL,
	"total_row_count" integer NOT NULL,
	"changed_row_count" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publish_ledgers_pkey" PRIMARY KEY("game","target"),
	CONSTRAINT "publish_ledgers_total_row_count_nonnegative_chk" CHECK ("total_row_count" >= 0),
	CONSTRAINT "publish_ledgers_changed_row_count_nonnegative_chk" CHECK ("changed_row_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD COLUMN "image_resources" jsonb DEFAULT '{"defaultKey":null,"finishKeys":{},"defaultDimensions":null,"finishDimensions":{}}' NOT NULL;--> statement-breakpoint
CREATE INDEX "search_cards_kind_idx" ON "pokemon"."search_cards" ("kind");--> statement-breakpoint
CREATE INDEX "search_cards_hp_idx" ON "pokemon"."search_cards" ("hp");--> statement-breakpoint
CREATE INDEX "search_cards_retreat_idx" ON "pokemon"."search_cards" ("retreat");--> statement-breakpoint
CREATE INDEX "search_cards_deleted_at_idx" ON "pokemon"."search_cards" ("deleted_at");--> statement-breakpoint
CREATE INDEX "search_card_attacks_card_idx" ON "pokemon"."search_card_attacks" ("card_id");--> statement-breakpoint
CREATE INDEX "search_card_candidate_prints_locale_idx" ON "pokemon"."search_card_candidate_prints" ("request_locale");--> statement-breakpoint
CREATE INDEX "search_card_candidate_prints_deleted_at_idx" ON "pokemon"."search_card_candidate_prints" ("deleted_at");--> statement-breakpoint
CREATE INDEX "search_card_localizations_locale_name_idx" ON "pokemon"."search_card_localizations" ("locale","name");--> statement-breakpoint
CREATE INDEX "search_card_localizations_deleted_at_idx" ON "pokemon"."search_card_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "search_card_localization_moves_card_idx" ON "pokemon"."search_card_localization_moves" ("card_id","locale");--> statement-breakpoint
CREATE INDEX "search_card_localization_texts_card_idx" ON "pokemon"."search_card_localization_texts" ("card_id","locale");--> statement-breakpoint
CREATE INDEX "search_card_modifiers_card_idx" ON "pokemon"."search_card_modifiers" ("card_id","kind");--> statement-breakpoint
CREATE INDEX "publish_ledgers_target_idx" ON "pokemon_data"."publish_ledgers" ("target");--> statement-breakpoint
CREATE INDEX "publish_ledgers_published_at_idx" ON "pokemon_data"."publish_ledgers" ("published_at");--> statement-breakpoint
ALTER TABLE "search_publication_metadata" DROP CONSTRAINT "search_publication_metadata_game_chk", ADD CONSTRAINT "search_publication_metadata_game_chk" CHECK ("game" IN ('magic', 'hearthstone', 'yugioh', 'pokemon'));