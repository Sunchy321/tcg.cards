CREATE SCHEMA "pokemon_app";
--> statement-breakpoint
CREATE SCHEMA "pokemon_data";
--> statement-breakpoint
CREATE SCHEMA "pokemon";
--> statement-breakpoint
CREATE TYPE "pokemon"."card_kind" AS ENUM('pokemon', 'trainer', 'energy', 'card');--> statement-breakpoint
CREATE TYPE "pokemon"."locale" AS ENUM('en', 'ja', 'zhs', 'zht', 'ko', 'th', 'id', 'fr', 'de', 'it', 'es', 'pt', 'mx', 'nl', 'ru', 'pl');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_image_picture_status" AS ENUM('own', 'borrowed', 'missing');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_image_target_slot" AS ENUM('source', 'default', 'finish');--> statement-breakpoint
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
CREATE TABLE "pokemon"."sets" (
	"set_id" text PRIMARY KEY,
	"code" text,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"printed_size" integer,
	"release_date" text,
	"langs" "pokemon"."locale"[] DEFAULT '{}'::"pokemon"."locale"[] NOT NULL,
	"boosters" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sets_printed_size_nonnegative_chk" CHECK ("printed_size" is null or "printed_size" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."set_localizations" (
	"set_id" text,
	"lang" "pokemon"."locale",
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "set_localizations_pkey" PRIMARY KEY("set_id","lang")
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species" (
	"dex" integer PRIMARY KEY,
	"name" text NOT NULL,
	"generation" integer NOT NULL,
	"category" text NOT NULL,
	"family" text NOT NULL,
	"types" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_dex_positive_chk" CHECK ("dex" >= 1),
	CONSTRAINT "species_generation_positive_chk" CHECK ("generation" >= 1)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species_forms" (
	"dex" integer,
	"id" text,
	"name" text NOT NULL,
	"category" text,
	"generation" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_forms_pkey" PRIMARY KEY("dex","id"),
	CONSTRAINT "species_forms_generation_positive_chk" CHECK ("generation" >= 1)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species_localizations" (
	"dex" integer,
	"locale" "pokemon"."locale",
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_localizations_pkey" PRIMARY KEY("dex","locale")
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."asset_images" (
	"key" text PRIMARY KEY,
	"format" text NOT NULL,
	"source" text NOT NULL,
	"sha256" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_size" integer NOT NULL,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "asset_images_sha256_format_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "asset_images_key_format_chk" CHECK ("key" ~ '^[0-9a-f]{2}/[0-9a-f]{64}\.(avif|png|jpg|webp)$'),
	CONSTRAINT "asset_images_format_chk" CHECK ("format" in ('avif', 'png', 'jpeg', 'webp')),
	CONSTRAINT "asset_images_source_chk" CHECK ("source" in ('cardcorpus', 'manual')),
	CONSTRAINT "asset_images_dimensions_positive_chk" CHECK ("width" > 0 and "height" > 0),
	CONSTRAINT "asset_images_byte_size_positive_chk" CHECK ("byte_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_app"."card_image_associations" (
	"target_id" uuid PRIMARY KEY,
	"manual_asset_key" text,
	"source_picture_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_associations_has_image_chk" CHECK ("manual_asset_key" is not null or "source_picture_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_image_source_files" (
	"source_picture_id" text PRIMARY KEY,
	"asset_key" text NOT NULL,
	"source_url" text NOT NULL,
	"downloaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_source_files_source_picture_id_format_chk" CHECK ("source_picture_id" ~ '^[0-9a-f]{32}$'),
	CONSTRAINT "card_image_source_files_source_url_nonempty_chk" CHECK (length(btrim("source_url")) > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_image_source_variants" (
	"source_set_id" text,
	"source_card_id" text,
	"variant_id" text,
	"language" text NOT NULL,
	"finish" text NOT NULL,
	"is_default_variant" boolean DEFAULT false NOT NULL,
	"split_key" text NOT NULL,
	"picture_status" "pokemon_data"."card_image_picture_status" NOT NULL,
	"source_picture_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_source_variants_pkey" PRIMARY KEY("source_set_id","source_card_id","variant_id"),
	CONSTRAINT "card_image_source_variants_locator_nonempty_chk" CHECK (length("source_set_id") > 0 and length("source_card_id") > 0 and length("variant_id") > 0),
	CONSTRAINT "card_image_source_variants_language_nonempty_chk" CHECK (length("language") > 0),
	CONSTRAINT "card_image_source_variants_finish_nonempty_chk" CHECK (length("finish") > 0),
	CONSTRAINT "card_image_source_variants_split_key_nonempty_chk" CHECK (length("split_key") > 0),
	CONSTRAINT "card_image_source_variants_picture_shape_chk" CHECK ((
      ("picture_status" = 'own'
        and "source_picture_id" is not null
        and "source_picture_id" ~ '^[0-9a-f]{32}$')
      or ("picture_status" <> 'own' and "source_picture_id" is null)
    ))
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."card_image_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"source_set_id" text NOT NULL,
	"source_card_id" text NOT NULL,
	"source_variant_id" text NOT NULL,
	"slot_kind" "pokemon_data"."card_image_target_slot" DEFAULT 'source'::"pokemon_data"."card_image_target_slot" NOT NULL,
	"finish" text,
	"print_card_id" text,
	"print_set" text,
	"print_number" text,
	"print_lang" "pokemon"."locale",
	"source_picture_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_targets_locator_nonempty_chk" CHECK (length("source_set_id") > 0 and length("source_card_id") > 0 and length("source_variant_id") > 0),
	CONSTRAINT "card_image_targets_slot_shape_chk" CHECK ((
      ("print_card_id" is null
        and "print_set" is null
        and "print_number" is null
        and "print_lang" is null
        and "slot_kind" = 'source'
        and "finish" is null)
      or ("print_card_id" is not null
        and length("print_card_id") > 0
        and "print_set" is not null
        and length("print_set") > 0
        and "print_number" is not null
        and length("print_number") > 0
        and "print_lang" is not null
        and (
          ("slot_kind" = 'default' and "finish" is null)
          or ("slot_kind" = 'finish' and "finish" is not null and length("finish") > 0)
        ))
    )),
	CONSTRAINT "card_image_targets_source_picture_id_format_chk" CHECK ("source_picture_id" is null or "source_picture_id" ~ '^[0-9a-f]{32}$')
);
--> statement-breakpoint
CREATE INDEX "cards_kind_idx" ON "pokemon"."cards" ("kind");--> statement-breakpoint
CREATE INDEX "cards_deleted_at_idx" ON "pokemon"."cards" ("deleted_at");--> statement-breakpoint
CREATE INDEX "card_localizations_locale_name_idx" ON "pokemon"."card_localizations" ("locale","name");--> statement-breakpoint
CREATE INDEX "card_localizations_deleted_at_idx" ON "pokemon"."card_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "prints_card_id_idx" ON "pokemon"."prints" ("card_id");--> statement-breakpoint
CREATE INDEX "prints_set_idx" ON "pokemon"."prints" ("set");--> statement-breakpoint
CREATE INDEX "prints_deleted_at_idx" ON "pokemon"."prints" ("deleted_at");--> statement-breakpoint
CREATE INDEX "sets_deleted_at_idx" ON "pokemon"."sets" ("deleted_at");--> statement-breakpoint
CREATE INDEX "set_localizations_deleted_at_idx" ON "pokemon"."set_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_deleted_at_idx" ON "pokemon"."species" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_forms_deleted_at_idx" ON "pokemon"."species_forms" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_localizations_deleted_at_idx" ON "pokemon"."species_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "asset_images_sha256_idx" ON "pokemon_data"."asset_images" ("sha256");--> statement-breakpoint
CREATE INDEX "card_image_associations_manual_asset_key_idx" ON "pokemon_app"."card_image_associations" ("manual_asset_key");--> statement-breakpoint
CREATE INDEX "card_image_associations_source_picture_id_idx" ON "pokemon_app"."card_image_associations" ("source_picture_id");--> statement-breakpoint
CREATE INDEX "card_image_source_files_asset_key_idx" ON "pokemon_data"."card_image_source_files" ("asset_key");--> statement-breakpoint
CREATE INDEX "card_image_source_variants_source_picture_id_idx" ON "pokemon_data"."card_image_source_variants" ("source_picture_id");--> statement-breakpoint
CREATE INDEX "card_image_source_variants_language_idx" ON "pokemon_data"."card_image_source_variants" ("language");--> statement-breakpoint
CREATE INDEX "card_image_source_variants_finish_idx" ON "pokemon_data"."card_image_source_variants" ("finish");--> statement-breakpoint
CREATE UNIQUE INDEX "card_image_targets_source_locator_uq" ON "pokemon_data"."card_image_targets" ("source_set_id","source_card_id","source_variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "card_image_targets_print_default_uq" ON "pokemon_data"."card_image_targets" ("print_card_id","print_set","print_number","print_lang") WHERE "slot_kind" = 'default';--> statement-breakpoint
CREATE UNIQUE INDEX "card_image_targets_print_finish_uq" ON "pokemon_data"."card_image_targets" ("print_card_id","print_set","print_number","print_lang","finish") WHERE "slot_kind" = 'finish';--> statement-breakpoint
CREATE INDEX "card_image_targets_print_locator_idx" ON "pokemon_data"."card_image_targets" ("print_card_id","print_set","print_number","print_lang");--> statement-breakpoint
CREATE INDEX "card_image_targets_source_picture_id_idx" ON "pokemon_data"."card_image_targets" ("source_picture_id");--> statement-breakpoint
CREATE INDEX "card_image_targets_active_idx" ON "pokemon_data"."card_image_targets" ("active");--> statement-breakpoint
ALTER TABLE "pokemon"."card_localizations" ADD CONSTRAINT "card_localizations_card_id_cards_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "pokemon"."cards"("card_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD CONSTRAINT "prints_card_id_cards_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "pokemon"."cards"("card_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."set_localizations" ADD CONSTRAINT "set_localizations_set_id_sets_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "pokemon"."sets"("set_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."species_forms" ADD CONSTRAINT "species_forms_dex_species_dex_fkey" FOREIGN KEY ("dex") REFERENCES "pokemon"."species"("dex") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."species_localizations" ADD CONSTRAINT "species_localizations_dex_species_dex_fkey" FOREIGN KEY ("dex") REFERENCES "pokemon"."species"("dex") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_target_id_card_image_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "pokemon_data"."card_image_targets"("id");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_manual_asset_key_asset_images_key_fkey" FOREIGN KEY ("manual_asset_key") REFERENCES "pokemon_data"."asset_images"("key");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_SM0B3j3B5gqk_fkey" FOREIGN KEY ("source_picture_id") REFERENCES "pokemon_data"."card_image_source_files"("source_picture_id");--> statement-breakpoint
ALTER TABLE "pokemon_data"."card_image_source_files" ADD CONSTRAINT "card_image_source_files_asset_key_asset_images_key_fkey" FOREIGN KEY ("asset_key") REFERENCES "pokemon_data"."asset_images"("key") ON DELETE CASCADE;