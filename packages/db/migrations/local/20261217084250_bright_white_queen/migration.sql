CREATE TABLE "pokemon_data"."cardcorpus_counterparts" (
	"set_id" text,
	"card_id" text,
	"target_catalog" text,
	"target_set_id" text NOT NULL,
	"target_card_id" text NOT NULL,
	"print_count" integer NOT NULL,
	"via" text,
	CONSTRAINT "cardcorpus_counterparts_pkey" PRIMARY KEY("set_id","card_id","target_catalog"),
	CONSTRAINT "cardcorpus_counterparts_print_count_positive_chk" CHECK ("print_count" >= 1),
	CONSTRAINT "cardcorpus_counterparts_via_chk" CHECK ("via" is null or "via" in ('original', 'reprint'))
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_paintings" (
	"painting_id" text PRIMARY KEY,
	"first_print_set_id" text NOT NULL,
	"first_print_card_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_paintings_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_painting_members" (
	"painting_id" text,
	"set_id" text,
	"card_id" text,
	"group_index" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "cardcorpus_painting_members_pkey" PRIMARY KEY("painting_id","set_id","card_id"),
	CONSTRAINT "cardcorpus_painting_members_group_index_nonnegative_chk" CHECK ("group_index" >= 0),
	CONSTRAINT "cardcorpus_painting_members_position_nonnegative_chk" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_plays" (
	"play_id" text PRIMARY KEY,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_plays_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_play_members" (
	"play_id" text,
	"set_id" text,
	"card_id" text,
	"position" integer NOT NULL,
	"basis" text,
	CONSTRAINT "cardcorpus_play_members_pkey" PRIMARY KEY("play_id","set_id","card_id"),
	CONSTRAINT "cardcorpus_play_members_position_nonnegative_chk" CHECK ("position" >= 0)
);
