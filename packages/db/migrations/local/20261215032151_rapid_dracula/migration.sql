CREATE TABLE "yugioh_data"."legality_config" (
	"id" text PRIMARY KEY,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "legality_config_scope_uq" ON "yugioh_data"."legality_config" ("kind") WHERE "kind" = 'format_scope';--> statement-breakpoint
CREATE INDEX "legality_config_kind_idx" ON "yugioh_data"."legality_config" ("kind");