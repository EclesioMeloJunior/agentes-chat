-- deploy-safe: the check comes back at once below with one more kind, so every row any version writes still passes
ALTER TABLE "surface_deliveries" DROP CONSTRAINT "surface_deliveries_kind";--> statement-breakpoint
ALTER TABLE "surface_deliveries" ADD CONSTRAINT "surface_deliveries_kind" CHECK ("surface_deliveries"."kind" in ('reply', 'linked', 'nudge', 'reaction'));