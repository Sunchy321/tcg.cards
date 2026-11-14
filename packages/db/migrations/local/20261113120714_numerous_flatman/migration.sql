CREATE TABLE "hearthstone_data"."legality_config" (
	"id" text PRIMARY KEY,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL,
	CONSTRAINT "legality_config_row_shape_ck" CHECK ((
    ("kind" = 'format_scope' and jsonb_typeof("content"->'formats') = 'array')
    or ("kind" = 'overall'
      and jsonb_typeof("content"->'position') = 'number'
      and jsonb_typeof("content"->'cardIds') = 'array'
      and jsonb_typeof("content"->'status') = 'string'
      and jsonb_typeof("content"->'payload') = 'object')
    or ("kind" = 'format'
      and jsonb_typeof("content"->'position') = 'number'
      and jsonb_typeof("content"->'formats') = 'array'
      and jsonb_typeof("content"->'cardIds') = 'array'
      and jsonb_typeof("content"->'status') = 'string'
      and jsonb_typeof("content"->'payload') = 'object')
  ))
);
--> statement-breakpoint
CREATE TABLE "magic_data"."legality_config" (
	"id" text PRIMARY KEY,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL,
	CONSTRAINT "legality_config_row_shape_ck" CHECK ((
    ("kind" = 'format_scope' and jsonb_typeof("content"->'formats') = 'array')
    or ("kind" = 'overall'
      and jsonb_typeof("content"->'position') = 'number'
      and jsonb_typeof("content"->'cardIds') = 'array'
      and jsonb_typeof("content"->'status') = 'string'
      and jsonb_typeof("content"->'payload') = 'object')
    or ("kind" = 'format'
      and jsonb_typeof("content"->'position') = 'number'
      and jsonb_typeof("content"->'formats') = 'array'
      and jsonb_typeof("content"->'cardIds') = 'array'
      and jsonb_typeof("content"->'status') = 'string'
      and jsonb_typeof("content"->'payload') = 'object')
  ))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "legality_config_scope_uq" ON "hearthstone_data"."legality_config" ("kind") WHERE "kind" = 'format_scope';--> statement-breakpoint
CREATE INDEX "legality_config_kind_idx" ON "hearthstone_data"."legality_config" ("kind");--> statement-breakpoint
CREATE UNIQUE INDEX "legality_config_scope_uq" ON "magic_data"."legality_config" ("kind") WHERE "kind" = 'format_scope';--> statement-breakpoint
CREATE INDEX "legality_config_kind_idx" ON "magic_data"."legality_config" ("kind");