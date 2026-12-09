CREATE TABLE "hearthstone"."years" (
	"id" text PRIMARY KEY,
	"year" integer,
	"start" date CONSTRAINT "hearthstone_years_start_unique" UNIQUE NULLS NOT DISTINCT,
	"names" jsonb NOT NULL,
	"colors" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hearthstone"."sets" ADD CONSTRAINT "sets_year_years_id_fkey" FOREIGN KEY ("year") REFERENCES "hearthstone"."years"("id");