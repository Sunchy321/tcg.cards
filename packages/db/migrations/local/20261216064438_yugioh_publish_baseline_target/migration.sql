ALTER TABLE "yugioh_data"."publish_baselines" DROP CONSTRAINT "publish_baselines_pkey";--> statement-breakpoint
ALTER TABLE "yugioh_data"."publish_baselines" ADD PRIMARY KEY ("game","target");