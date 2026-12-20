-- deploy-safe: out of the Drizzle schema since 0431; the release before this one names none of these
DROP TABLE "forum_turns";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
DROP TABLE "forum_participants";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
DROP TABLE "forum_topics";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
ALTER TABLE "channels" DROP COLUMN "category_id";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
DROP TABLE "channel_categories";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
DROP TABLE "surface_page_links";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
ALTER TABLE "surface_links" DROP COLUMN "pin_hash", DROP COLUMN "pin_failures", DROP COLUMN "pin_locked_until", DROP COLUMN "pin_lockouts";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
ALTER TABLE "machines" DROP COLUMN "spill_others";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431 (the column's index goes with it)
ALTER TABLE "issues" DROP COLUMN "assignee_type", DROP COLUMN "assignee_id";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
ALTER TABLE "connector_tool_pins" DROP COLUMN "pending_fingerprint", DROP COLUMN "pending_description", DROP COLUMN "pending_schema", DROP COLUMN "changed_at";--> statement-breakpoint
-- deploy-safe: out of the Drizzle schema since 0431
ALTER TABLE "organization_invite_links" DROP COLUMN "role";
