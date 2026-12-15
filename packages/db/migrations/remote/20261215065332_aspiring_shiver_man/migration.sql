ALTER TABLE "yugioh"."cards" ADD COLUMN "type_main" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "yugioh"."cards" ADD COLUMN "type_sub" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "ruby_name" text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "typeline" text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "pendulum_text" text;--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" ADD COLUMN "text" text;--> statement-breakpoint
ALTER TABLE "yugioh"."cards" DROP COLUMN "type";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP COLUMN "name_ruby";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP COLUMN "types_text";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP COLUMN "pendulum_description";--> statement-breakpoint
ALTER TABLE "yugioh"."card_localizations" DROP COLUMN "description";