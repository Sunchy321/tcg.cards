CREATE UNIQUE INDEX "legality_config_keywords_uq" ON "magic_data"."legality_config" ("kind") WHERE "kind" = 'format_keywords';--> statement-breakpoint
ALTER TABLE "magic_data"."legality_config" DROP CONSTRAINT "legality_config_row_shape_ck", ADD CONSTRAINT "legality_config_row_shape_ck" CHECK ((
    ("kind" = 'format_scope' and jsonb_typeof("content"->'formats') = 'array')
    or ("kind" = 'format_keywords' and jsonb_typeof("content"->'keywords') = 'array')
    or ("kind" = 'overall'
      and jsonb_typeof("content"->'position') = 'number'
      and jsonb_typeof("content"->'cardIds') = 'array'
      and jsonb_typeof("content"->'status') = 'string'
      and jsonb_typeof("content"->'payload') = 'object')
    or ("kind" = 'format'
      and (
        (jsonb_typeof("content"->'source') = 'string'
          and "content"->>'source' = 'announcement'
          and jsonb_typeof("content"->'position') = 'number')
        or (jsonb_typeof("content"->'position') = 'number'
          and jsonb_typeof("content"->'formats') = 'array'
          and jsonb_typeof("content"->'cardIds') = 'array'
          and jsonb_typeof("content"->'status') = 'string'
          and jsonb_typeof("content"->'payload') = 'object')
      ))
  ));