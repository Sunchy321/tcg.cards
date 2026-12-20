CREATE TYPE "pokemon_app"."card_image_download_item_status" AS ENUM('pending', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "pokemon_app"."card_image_manual_action" AS ENUM('upload', 'replace', 'restore_source', 'restore_history');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_image_picture_status" AS ENUM('own', 'borrowed', 'missing');--> statement-breakpoint
CREATE TYPE "pokemon_app"."card_image_review_kind" AS ENUM('source_update_conflict', 'source_withdrawn', 'association_ambiguous');--> statement-breakpoint
CREATE TYPE "pokemon_app"."card_image_review_resolution" AS ENUM('keep_manual', 'use_source', 'keep_current', 'assign_target');--> statement-breakpoint
CREATE TYPE "pokemon_app"."card_image_review_status" AS ENUM('pending', 'resolved', 'superseded');--> statement-breakpoint
CREATE TYPE "pokemon_data"."card_image_target_slot" AS ENUM('source', 'default', 'finish');--> statement-breakpoint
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
CREATE TABLE "pokemon_app"."card_image_cleanup_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"asset_key" text NOT NULL,
	"sha256" text NOT NULL,
	"format" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"cleaned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_cleanup_history_sha256_format_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "card_image_cleanup_history_format_chk" CHECK ("format" in ('avif', 'png', 'jpeg', 'webp')),
	CONSTRAINT "card_image_cleanup_history_byte_size_positive_chk" CHECK ("byte_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_app"."card_image_download_items" (
	"task_run_id" uuid,
	"source_picture_id" text,
	"status" "pokemon_app"."card_image_download_item_status" DEFAULT 'pending'::"pokemon_app"."card_image_download_item_status" NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_code" text,
	"error_message" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_download_items_pkey" PRIMARY KEY("task_run_id","source_picture_id"),
	CONSTRAINT "card_image_download_items_source_picture_id_format_chk" CHECK ("source_picture_id" ~ '^[0-9a-f]{32}$'),
	CONSTRAINT "card_image_download_items_attempts_nonnegative_chk" CHECK ("attempts" >= 0),
	CONSTRAINT "card_image_download_items_completion_shape_chk" CHECK ((
      ("status" = 'completed' and "completed_at" is not null)
      or ("status" <> 'completed' and "completed_at" is null)
    )),
	CONSTRAINT "card_image_download_items_failed_error_chk" CHECK ("status" <> 'failed' or ("error_code" is not null and length(btrim("error_code")) > 0))
);
--> statement-breakpoint
CREATE TABLE "pokemon_app"."card_image_download_settings" (
	"id" text PRIMARY KEY DEFAULT 'global',
	"concurrency" integer DEFAULT 6 NOT NULL,
	"reserve_bytes" bigint DEFAULT 5368709120 NOT NULL,
	"timeout_ms" integer DEFAULT 30000 NOT NULL,
	"max_retries" integer DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_download_settings_singleton_chk" CHECK ("id" = 'global'),
	CONSTRAINT "card_image_download_settings_concurrency_chk" CHECK ("concurrency" >= 1),
	CONSTRAINT "card_image_download_settings_reserve_bytes_chk" CHECK ("reserve_bytes" >= 0),
	CONSTRAINT "card_image_download_settings_timeout_ms_chk" CHECK ("timeout_ms" > 0),
	CONSTRAINT "card_image_download_settings_max_retries_chk" CHECK ("max_retries" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_app"."card_image_manual_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"target_id" uuid NOT NULL,
	"action" "pokemon_app"."card_image_manual_action" NOT NULL,
	"print_card_id" text,
	"print_set" text,
	"print_number" text,
	"print_lang" "pokemon"."locale",
	"source_set_id" text NOT NULL,
	"source_card_id" text NOT NULL,
	"source_variant_id" text NOT NULL,
	"previous_asset_key" text,
	"previous_manual_asset_key" text,
	"previous_source_picture_id" text,
	"asset_key" text,
	"source_picture_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_manual_history_action_shape_chk" CHECK ((
      ("action" = 'restore_source' and "source_picture_id" is not null and "asset_key" is null)
      or ("action" in ('upload', 'replace', 'restore_history')
        and "asset_key" is not null and "source_picture_id" is null)
    )),
	CONSTRAINT "card_image_manual_history_locator_nonempty_chk" CHECK (length("source_set_id") > 0 and length("source_card_id") > 0 and length("source_variant_id") > 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_app"."card_image_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"target_id" uuid NOT NULL,
	"kind" "pokemon_app"."card_image_review_kind" NOT NULL,
	"status" "pokemon_app"."card_image_review_status" DEFAULT 'pending'::"pokemon_app"."card_image_review_status" NOT NULL,
	"current_asset_key" text,
	"current_source_picture_id" text,
	"candidate_source_picture_id" text,
	"candidate_asset_key" text,
	"candidates" jsonb DEFAULT '[]' NOT NULL,
	"resolution" "pokemon_app"."card_image_review_resolution",
	"resolution_detail" jsonb DEFAULT '{}' NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_image_reviews_status_shape_chk" CHECK ((
      ("status" = 'pending' and "resolution" is null and "resolved_at" is null)
      or ("status" = 'resolved' and "resolution" is not null and "resolved_at" is not null)
      or ("status" = 'superseded' and "resolved_at" is null)
    ))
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
CREATE INDEX "asset_images_sha256_idx" ON "pokemon_data"."asset_images" ("sha256");--> statement-breakpoint
CREATE INDEX "card_image_associations_manual_asset_key_idx" ON "pokemon_app"."card_image_associations" ("manual_asset_key");--> statement-breakpoint
CREATE INDEX "card_image_associations_source_picture_id_idx" ON "pokemon_app"."card_image_associations" ("source_picture_id");--> statement-breakpoint
CREATE INDEX "card_image_cleanup_history_cleaned_at_idx" ON "pokemon_app"."card_image_cleanup_history" ("cleaned_at");--> statement-breakpoint
CREATE INDEX "card_image_cleanup_history_asset_key_idx" ON "pokemon_app"."card_image_cleanup_history" ("asset_key");--> statement-breakpoint
CREATE INDEX "card_image_download_items_run_status_idx" ON "pokemon_app"."card_image_download_items" ("task_run_id","status");--> statement-breakpoint
CREATE INDEX "card_image_download_items_status_idx" ON "pokemon_app"."card_image_download_items" ("status");--> statement-breakpoint
CREATE INDEX "card_image_manual_history_target_idx" ON "pokemon_app"."card_image_manual_history" ("target_id","created_at");--> statement-breakpoint
CREATE INDEX "card_image_manual_history_asset_key_idx" ON "pokemon_app"."card_image_manual_history" ("asset_key");--> statement-breakpoint
CREATE INDEX "card_image_manual_history_source_picture_id_idx" ON "pokemon_app"."card_image_manual_history" ("source_picture_id");--> statement-breakpoint
CREATE INDEX "card_image_reviews_target_idx" ON "pokemon_app"."card_image_reviews" ("target_id");--> statement-breakpoint
CREATE INDEX "card_image_reviews_status_idx" ON "pokemon_app"."card_image_reviews" ("status");--> statement-breakpoint
CREATE INDEX "card_image_reviews_kind_idx" ON "pokemon_app"."card_image_reviews" ("kind");--> statement-breakpoint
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
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_target_id_card_image_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "pokemon_data"."card_image_targets"("id");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_manual_asset_key_asset_images_key_fkey" FOREIGN KEY ("manual_asset_key") REFERENCES "pokemon_data"."asset_images"("key");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_associations" ADD CONSTRAINT "card_image_associations_SM0B3j3B5gqk_fkey" FOREIGN KEY ("source_picture_id") REFERENCES "pokemon_data"."card_image_source_files"("source_picture_id");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_manual_history" ADD CONSTRAINT "card_image_manual_history_target_id_card_image_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "pokemon_data"."card_image_targets"("id");--> statement-breakpoint
ALTER TABLE "pokemon_app"."card_image_reviews" ADD CONSTRAINT "card_image_reviews_target_id_card_image_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "pokemon_data"."card_image_targets"("id");--> statement-breakpoint
ALTER TABLE "pokemon_data"."card_image_source_files" ADD CONSTRAINT "card_image_source_files_asset_key_asset_images_key_fkey" FOREIGN KEY ("asset_key") REFERENCES "pokemon_data"."asset_images"("key") ON DELETE CASCADE;