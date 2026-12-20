-- Open jobs by their key's start, for `routineJobAlive` (a byte range of this index). Built concurrently, outside any
-- transaction (`migrateInSteps`): a plain build would hold every job queued meanwhile. IF NOT EXISTS: a database where
-- the same index was already built by hand keeps it, unbuilt again. One that a cut-short build left invalid is renamed
-- out of the way first (a rename of an index holds no writes) and dropped with the earlier name of it.
-- deploy-safe: no version of the server ever made or read this index.
DROP INDEX CONCURRENTLY IF EXISTS "outbox_open_dedupe_idx";--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
             WHERE c.relname = 'outbox_open_dedupe2_idx' AND c.relnamespace = current_schema()::regnamespace AND NOT i.indisvalid) THEN
    ALTER INDEX "outbox_open_dedupe2_idx" RENAME TO "outbox_open_dedupe_idx"; -- deploy-safe: an invalid index, read by nothing
  END IF;
END $$;--> statement-breakpoint
-- deploy-safe: what the statement before renamed, invalid, or nothing.
DROP INDEX CONCURRENTLY IF EXISTS "outbox_open_dedupe_idx";--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "outbox_open_dedupe2_idx" ON "outbox" USING btree ("dedupe_key" text_pattern_ops) WHERE "outbox"."status" in ('pending', 'processing');
