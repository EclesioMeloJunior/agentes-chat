-- Gemini plans' usage is no longer read (Google's guidance: third-party apps don't read Antigravity's quota). What was
-- read before goes, so no meter shows it and no sweep checks it again.
UPDATE "machine_accounts" SET "usage" = NULL WHERE "kind" = 'antigravity' AND "usage" IS NOT NULL;
--> statement-breakpoint
-- Long work paused near a Gemini plan's limit (the pause line) paused on such a reading: it goes on now, instead of at
-- that reading's reset. A run the plan itself refused keeps its wait.
UPDATE "outbox" o SET "next_attempt_at" = now()
FROM "agent_runs" r
WHERE o."kind" = 'agent_run.execute'
  AND o."status" = 'pending'
  AND o."next_attempt_at" > now()
  AND o."payload"->>'runId' = r."id"::text
  AND r."status" = 'waiting_input'
  AND coalesce(r."state", r."transcript")->'waitingForBrain'->>'code' = 'usage_pause'
  AND coalesce(r."state", r."transcript")->'waitingForBrain'->>'waitKey' LIKE 'plan:%:antigravity:%';
