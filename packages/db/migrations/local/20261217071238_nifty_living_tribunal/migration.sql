CREATE TABLE "pokemon_data"."cardcorpus_texts" (
	"set_id" text,
	"card_id" text,
	"checked" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_texts_pkey" PRIMARY KEY("set_id","card_id"),
	CONSTRAINT "cardcorpus_texts_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
