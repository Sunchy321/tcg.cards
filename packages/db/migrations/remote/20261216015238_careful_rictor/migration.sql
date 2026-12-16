CREATE TABLE "yugioh"."search_cards" (
	"card_id" text PRIMARY KEY,
	"cid" bigint,
	"password" varchar(8),
	"ambit" "ambit" NOT NULL,
	"type_main" text[] NOT NULL,
	"type_sub" text[] NOT NULL,
	"attribute" bigint,
	"race" bigint,
	"level" integer,
	"rank" integer,
	"link" integer,
	"scale_left" integer,
	"scale_right" integer,
	"link_arrows" integer DEFAULT 0 NOT NULL,
	"attack" integer,
	"defense" integer,
	"legalities" jsonb NOT NULL,
	"primary_image_r2_key" text,
	"primary_image_sha256" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "yugioh"."search_card_localizations" (
	"card_id" text,
	"locale" text,
	"source" text DEFAULT '',
	"name" text,
	"ruby_name" text,
	"typeline" text,
	"text" text,
	"pendulum_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "search_card_localizations_pkey" PRIMARY KEY("card_id","locale","source")
);
--> statement-breakpoint
ALTER TABLE "search_publication_metadata" DROP CONSTRAINT "search_publication_metadata_game_chk", ADD CONSTRAINT "search_publication_metadata_game_chk" CHECK ("game" IN ('magic', 'hearthstone', 'yugioh'));