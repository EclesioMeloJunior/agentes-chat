-- A location request (`ask_location`, ADR 0277) is a question of its own kind: the person shares their location once,
-- the agent reads the point (`answer`), the card only the place the device named (`shared_location`).
ALTER TABLE "agent_questions" ADD COLUMN "kind" text DEFAULT 'question' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_questions" ADD COLUMN "shared_location" jsonb;
