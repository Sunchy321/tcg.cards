CREATE TABLE "hearthstone_data"."legality_classification_pools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hearthstone_data"."legality_classification_pool_members" (
	"pool_id" uuid,
	"card_id" text,
	CONSTRAINT "legality_classification_pool_members_pkey" PRIMARY KEY("pool_id","card_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "legality_classification_pools_name_uq" ON "hearthstone_data"."legality_classification_pools" ("name");--> statement-breakpoint
CREATE INDEX "legality_classification_pool_members_card_id_idx" ON "hearthstone_data"."legality_classification_pool_members" ("card_id");--> statement-breakpoint
ALTER TABLE "hearthstone_data"."legality_classification_pool_members" ADD CONSTRAINT "legality_classification_pool_members_cIImu7GKhViV_fkey" FOREIGN KEY ("pool_id") REFERENCES "hearthstone_data"."legality_classification_pools"("id") ON DELETE CASCADE;