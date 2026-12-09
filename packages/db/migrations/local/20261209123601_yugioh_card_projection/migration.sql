-- Existing numeric identities need a verified mapping before moving to canonical codes.
LOCK TABLE "yugioh"."cards", "yugioh_data"."publish_batch_rows" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "yugioh"."cards")
    OR EXISTS (SELECT 1 FROM "yugioh_data"."publish_batch_rows") THEN
    RAISE EXCEPTION 'Yu-Gi-Oh! legacy card IDs require a verified mapping before this migration.';
  END IF;
END
$$;--> statement-breakpoint
DROP INDEX "yugioh_data"."card_sources_source_card_id_uidx";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "source" text DEFAULT '';--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" ADD COLUMN "dataset" text DEFAULT '';--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP CONSTRAINT "card_localizations_pkey";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD PRIMARY KEY ("card_id","locale","source");--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" DROP CONSTRAINT "card_sources_pkey";--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" ADD PRIMARY KEY ("source","dataset","source_record_id");--> statement-breakpoint
-- PostgreSQL requires identity and foreign key dependencies to be removed before changing these types.
ALTER TABLE "yugioh"."card_localizations" DROP CONSTRAINT "card_localizations_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" DROP CONSTRAINT "card_name_variants_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" DROP CONSTRAINT "card_sources_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_image_sources" DROP CONSTRAINT "card_image_sources_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh"."cards" ALTER COLUMN "id" DROP IDENTITY;--> statement-breakpoint
ALTER TABLE "yugioh"."cards" ALTER COLUMN "id" SET DATA TYPE text USING "id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_image_sources" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh_data"."publish_batch_rows" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD CONSTRAINT "card_localizations_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" ADD CONSTRAINT "card_name_variants_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_sources" ADD CONSTRAINT "card_sources_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id");--> statement-breakpoint
ALTER TABLE "yugioh_data"."card_image_sources" ADD CONSTRAINT "card_image_sources_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id");
