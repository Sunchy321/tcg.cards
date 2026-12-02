CREATE TABLE "hearthstone_data"."legality_derivation_relations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"source_card_id" text NOT NULL,
	"target_card_id" text NOT NULL,
	"format_id" text,
	CONSTRAINT "legality_derivation_relations_pair_scope_uq" UNIQUE NULLS NOT DISTINCT("source_card_id","target_card_id","format_id")
);
