CREATE TYPE "pokemon"."piece_format" AS ENUM('legend', 'v_union');--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD COLUMN "piece_group_id" text;--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD COLUMN "piece_format" "pokemon"."piece_format";--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD COLUMN "piece_position" integer;--> statement-breakpoint
CREATE INDEX "prints_piece_group_idx" ON "pokemon"."prints" ("piece_group_id");--> statement-breakpoint
ALTER TABLE "pokemon"."prints" ADD CONSTRAINT "prints_piece_shape_chk" CHECK ((
      ("piece_group_id" is null and "piece_format" is null and "piece_position" is null)
      or ("piece_group_id" is not null
        and length("piece_group_id") > 0
        and "piece_format" is not null
        and "piece_position" is not null
        and "piece_position" >= 1)
    ));