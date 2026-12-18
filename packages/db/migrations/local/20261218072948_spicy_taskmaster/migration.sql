CREATE TABLE "pokemon"."sets" (
	"set_id" text PRIMARY KEY,
	"code" text,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"printed_size" integer,
	"release_date" text,
	"langs" "pokemon"."locale"[] DEFAULT '{}'::"pokemon"."locale"[] NOT NULL,
	"boosters" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "sets_printed_size_nonnegative_chk" CHECK ("printed_size" is null or "printed_size" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."set_localizations" (
	"set_id" text,
	"lang" "pokemon"."locale",
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "set_localizations_pkey" PRIMARY KEY("set_id","lang")
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species" (
	"dex" integer PRIMARY KEY,
	"name" text NOT NULL,
	"generation" integer NOT NULL,
	"category" text NOT NULL,
	"family" text NOT NULL,
	"types" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_dex_positive_chk" CHECK ("dex" >= 1),
	CONSTRAINT "species_generation_positive_chk" CHECK ("generation" >= 1)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species_forms" (
	"dex" integer,
	"id" text,
	"name" text NOT NULL,
	"category" text,
	"generation" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_forms_pkey" PRIMARY KEY("dex","id"),
	CONSTRAINT "species_forms_generation_positive_chk" CHECK ("generation" >= 1)
);
--> statement-breakpoint
CREATE TABLE "pokemon"."species_localizations" (
	"dex" integer,
	"locale" "pokemon"."locale",
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "species_localizations_pkey" PRIMARY KEY("dex","locale")
);
--> statement-breakpoint
CREATE INDEX "sets_deleted_at_idx" ON "pokemon"."sets" ("deleted_at");--> statement-breakpoint
CREATE INDEX "set_localizations_deleted_at_idx" ON "pokemon"."set_localizations" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_deleted_at_idx" ON "pokemon"."species" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_forms_deleted_at_idx" ON "pokemon"."species_forms" ("deleted_at");--> statement-breakpoint
CREATE INDEX "species_localizations_deleted_at_idx" ON "pokemon"."species_localizations" ("deleted_at");--> statement-breakpoint
ALTER TABLE "pokemon"."set_localizations" ADD CONSTRAINT "set_localizations_set_id_sets_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "pokemon"."sets"("set_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."species_forms" ADD CONSTRAINT "species_forms_dex_species_dex_fkey" FOREIGN KEY ("dex") REFERENCES "pokemon"."species"("dex") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pokemon"."species_localizations" ADD CONSTRAINT "species_localizations_dex_species_dex_fkey" FOREIGN KEY ("dex") REFERENCES "pokemon"."species"("dex") ON DELETE CASCADE;