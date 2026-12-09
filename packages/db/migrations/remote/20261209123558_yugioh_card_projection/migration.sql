-- Existing numeric identities need a verified mapping before moving to canonical codes.
LOCK TABLE "yugioh"."cards" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "yugioh"."cards") THEN
    RAISE EXCEPTION 'Yu-Gi-Oh! legacy card IDs require a verified mapping before this migration.';
  END IF;
END
$$;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "source" text DEFAULT '';--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP CONSTRAINT "card_localizations_pkey";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD PRIMARY KEY ("card_id","locale","source");--> statement-breakpoint
-- PostgreSQL requires identity and foreign key dependencies to be removed before changing these types.
ALTER TABLE "yugioh"."card_localizations" DROP CONSTRAINT "card_localizations_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" DROP CONSTRAINT "card_name_variants_card_id_cards_id_fkey";--> statement-breakpoint
ALTER TABLE "yugioh"."cards" ALTER COLUMN "id" DROP IDENTITY;--> statement-breakpoint
ALTER TABLE "yugioh"."cards" ALTER COLUMN "id" SET DATA TYPE text USING "id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" ALTER COLUMN "card_id" SET DATA TYPE text USING "card_id"::text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD CONSTRAINT "card_localizations_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "yugioh"."card_name_variants" ADD CONSTRAINT "card_name_variants_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id") ON DELETE CASCADE;
