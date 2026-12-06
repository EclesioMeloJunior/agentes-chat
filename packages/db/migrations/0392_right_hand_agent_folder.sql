-- A person's seat of the right hand that works in the agent's own folder on a one-user computer (ADR 0175, addendum of
-- 2026-12-04): at most one per workspace, removed seats included.
ALTER TABLE "right_hand_seats" ADD COLUMN "agent_folder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "right_hand_seats_one_agent_folder" ON "right_hand_seats" USING btree ("org_id") WHERE "right_hand_seats"."agent_folder";