ALTER TABLE "yugioh"."announcements" ADD COLUMN "format" text DEFAULT 'ocg' NOT NULL;--> statement-breakpoint
ALTER TABLE "yugioh"."announcement_items" ADD COLUMN "score" integer;