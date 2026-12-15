ALTER TABLE "magic"."announcement_items" ADD COLUMN "facet" text;--> statement-breakpoint
-- Convert only legality values, including overall statuses and format maps.
CREATE FUNCTION pg_temp.magic_score_encoding(value jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE jsonb_typeof(value)
    WHEN 'object' THEN (
      SELECT jsonb_object_agg(key, regexp_replace(entry, '^score-([0-9]+)$', 'score:\1'))
      FROM jsonb_each_text(value) AS items(key, entry)
    )
    ELSE to_jsonb(regexp_replace(value #>> '{}', '^score-([0-9]+)$', 'score:\1'))
  END
$$;
--> statement-breakpoint
UPDATE "magic"."cards"
SET "legalities" = pg_temp.magic_score_encoding("legalities"), updated_at = now()
WHERE "legalities"::text ~ '"score-[0-9]+"';
--> statement-breakpoint
UPDATE "magic"."prints"
SET "print_legalities" = pg_temp.magic_score_encoding("print_legalities"), updated_at = now()
WHERE "print_legalities"::text ~ '"score-[0-9]+"';
--> statement-breakpoint
UPDATE "magic"."search_cards"
SET "legalities" = pg_temp.magic_score_encoding("legalities"), updated_at = now()
WHERE "legalities"::text ~ '"score-[0-9]+"';
--> statement-breakpoint
DROP FUNCTION pg_temp.magic_score_encoding(jsonb);
