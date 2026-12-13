CREATE TABLE "yugioh"."formats" (
	"format_id" text PRIMARY KEY,
	"localization" jsonb NOT NULL,
	"sets" text[],
	"banlist" jsonb DEFAULT '[]' NOT NULL,
	"birthday" text,
	"deathdate" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL
);
