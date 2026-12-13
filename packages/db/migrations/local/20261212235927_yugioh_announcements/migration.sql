CREATE TABLE "yugioh"."announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"source" text NOT NULL,
	"date" text NOT NULL,
	"effective_date" text NOT NULL,
	"mode" text NOT NULL,
	"link" jsonb NOT NULL,
	"projection" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "yugioh"."announcement_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"announcement_id" uuid NOT NULL,
	"order" integer NOT NULL,
	"type" text NOT NULL,
	"format" text DEFAULT 'ocg' NOT NULL,
	"card_id" text NOT NULL,
	"status" text NOT NULL,
	"effective_date" text,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "announcement_items_parent_idx" ON "yugioh"."announcement_items" ("announcement_id","order");--> statement-breakpoint
ALTER TABLE "yugioh"."announcement_items" ADD CONSTRAINT "announcement_items_announcement_id_announcements_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "yugioh"."announcements"("id");--> statement-breakpoint
ALTER TABLE "yugioh"."announcement_items" ADD CONSTRAINT "announcement_items_card_id_cards_id_fkey" FOREIGN KEY ("card_id") REFERENCES "yugioh"."cards"("id");