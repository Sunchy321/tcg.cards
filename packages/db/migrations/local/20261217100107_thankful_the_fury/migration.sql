CREATE TABLE "pokemon_data"."cardcorpus_distributions" (
	"distribution_id" text PRIMARY KEY,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"series_id" text,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_distributions_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_distribution_series" (
	"series_id" text PRIMARY KEY,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_distribution_series_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_external_ids" (
	"platform" text,
	"language_scope" text DEFAULT '',
	"external_id" text,
	"status" text NOT NULL,
	"target_kind" text,
	"target_set_id" text,
	"target_card_id" text,
	"target_variant_id" text,
	"reason" text,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_external_ids_pkey" PRIMARY KEY("platform","language_scope","external_id"),
	CONSTRAINT "cardcorpus_external_ids_platform_chk" CHECK ("platform" in ('pokemontcg-io', 'tcgdex', 'tcgplayer', 'cardmarket')),
	CONSTRAINT "cardcorpus_external_ids_status_chk" CHECK ("status" in ('paired', 'checked', 'not_yet')),
	CONSTRAINT "cardcorpus_external_ids_target_kind_chk" CHECK ("target_kind" is null or "target_kind" in ('card', 'variant')),
	CONSTRAINT "cardcorpus_external_ids_pairing_chk" CHECK ((
      "status" = 'paired'
      and "target_kind" in ('card', 'variant')
      and "target_set_id" is not null
      and "target_card_id" is not null
      and "reason" is null
      and (("target_kind" = 'variant' and "target_variant_id" is not null)
        or ("target_kind" = 'card' and "target_variant_id" is null))
    ) or (
      "status" in ('checked', 'not_yet')
      and "target_kind" is null
      and "target_set_id" is null
      and "target_card_id" is null
      and "target_variant_id" is null
      and "reason" is not null
    )),
	CONSTRAINT "cardcorpus_external_ids_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_marketplaces" (
	"set_id" text,
	"card_id" text,
	"target_kind" text,
	"variant_id" text,
	"tcgplayer_product_ids" integer[],
	"cardmarket_product_ids" integer[],
	"tcgplayer_product_id" integer,
	"tcgplayer_subtype" text,
	"cardmarket_product_id" integer,
	"cardmarket_reverse_holo" boolean,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_marketplaces_pkey" PRIMARY KEY("set_id","card_id","target_kind","variant_id"),
	CONSTRAINT "cardcorpus_marketplaces_target_kind_chk" CHECK ("target_kind" in ('card', 'variant')),
	CONSTRAINT "cardcorpus_marketplaces_shape_chk" CHECK (((
      "target_kind" = 'card'
      and "variant_id" = ''
      and "tcgplayer_product_id" is null
      and "tcgplayer_subtype" is null
      and "cardmarket_product_id" is null
      and "cardmarket_reverse_holo" is null
    ) or (
      "target_kind" = 'variant'
      and "variant_id" <> ''
      and "tcgplayer_product_ids" is null
      and "cardmarket_product_ids" is null
    ))),
	CONSTRAINT "cardcorpus_marketplaces_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "pokemon_data"."cardcorpus_moved" (
	"address_key" text PRIMARY KEY,
	"kind" text NOT NULL,
	"set_id" text,
	"card_id" text,
	"address_id" text NOT NULL,
	"declaration" text NOT NULL,
	"target_kind" text,
	"target_set_id" text,
	"target_card_id" text,
	"target_address_id" text,
	"targets" jsonb NOT NULL,
	"data" jsonb NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "cardcorpus_moved_kind_chk" CHECK ("kind" in ('catalog', 'set', 'card', 'variant', 'painting')),
	CONSTRAINT "cardcorpus_moved_declaration_chk" CHECK ("declaration" in ('merged', 'moved', 'split', 'removed')),
	CONSTRAINT "cardcorpus_moved_target_kind_chk" CHECK ("target_kind" is null or "target_kind" in ('catalog', 'set', 'card', 'variant', 'painting')),
	CONSTRAINT "cardcorpus_moved_declaration_shape_chk" CHECK ((
      "declaration" in ('merged', 'moved')
      and "target_kind" is not null
      and "target_address_id" is not null
      and jsonb_array_length("targets") = 1
    ) or (
      "declaration" = 'split'
      and "target_kind" is null
      and "target_set_id" is null
      and "target_card_id" is null
      and "target_address_id" is null
      and jsonb_array_length("targets") >= 2
    ) or (
      "declaration" = 'removed'
      and "target_kind" is null
      and "target_set_id" is null
      and "target_card_id" is null
      and "target_address_id" is null
      and jsonb_array_length("targets") = 0
    )),
	CONSTRAINT "cardcorpus_moved_hash_format_chk" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
