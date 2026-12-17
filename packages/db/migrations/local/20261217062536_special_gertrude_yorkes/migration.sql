CREATE TABLE "pokemon_data"."cardcorpus_cards" (
	"set_id" text,
	"card_id" text,
	"language" text NOT NULL,
	"name" text NOT NULL,
	"english_name" text,
	"card_type" text,
	"number" text,
	"play_id" text,
	"painting_id" text,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_cards_pkey" PRIMARY KEY("set_id","card_id"),
	CONSTRAINT "cardcorpus_cards_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_sets" (
	"set_id" text PRIMARY KEY,
	"catalog" text NOT NULL,
	"language" text NOT NULL,
	"name" text NOT NULL,
	"english_name" text NOT NULL,
	"code" text,
	"era_id" text,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_sets_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
