CREATE TABLE "pokemon_data"."cardcorpus_artists" (
	"artist_id" text PRIMARY KEY,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_artists_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_characters" (
	"character_id" text PRIMARY KEY,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_characters_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_families" (
	"family_id" text PRIMARY KEY,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_families_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_species" (
	"dex" integer PRIMARY KEY,
	"name" text NOT NULL,
	"generation" integer NOT NULL,
	"family_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_species_dex_positive_chk" CHECK ("dex" >= 1),
	CONSTRAINT "cardcorpus_species_generation_positive_chk" CHECK ("generation" >= 1),
	CONSTRAINT "cardcorpus_species_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
