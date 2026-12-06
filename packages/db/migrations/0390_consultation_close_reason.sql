-- How a question or a hand-off between agents closed, for people: `answer` is written for the agent that asked.
-- Heads-up notes closed as they were written, with nothing to answer: delivered.
ALTER TABLE "agent_consultations" ADD COLUMN "close_reason" text;--> statement-breakpoint
UPDATE "agent_consultations" SET "close_reason" = 'delivered'
  WHERE "kind" = 'note' AND "status" = 'answered' AND "answer" IS NULL AND "target_run_id" IS NULL;
