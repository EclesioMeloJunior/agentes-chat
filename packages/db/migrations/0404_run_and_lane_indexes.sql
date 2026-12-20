-- No transaction holds this migration (`migrateInSteps`): Postgres refuses CONCURRENTLY inside one, and both tables are
-- written all the time. A statement that fails leaves the migration unrecorded, and the next start runs it again: hence
-- the DROP before each concurrent build, which leaves an invalid index under its name when it fails.
-- A run's rows of one action (`othersPersonalTools`), read whenever a run's steps are opened.
-- deploy-safe: only this migration builds the index, so the drop removes what a cut-short run of it left and nothing a running version has
DROP INDEX CONCURRENTLY IF EXISTS "audit_log_run_action_idx";--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "audit_log_run_action_idx" ON "audit_log" USING btree ("run_id","action") WHERE "audit_log"."run_id" is not null;--> statement-breakpoint
-- A lane's due jobs (`claimWhere` filters by kind), read at every claim.
-- deploy-safe: only this migration builds the index, so the drop removes what a cut-short run of it left and nothing a running version has
DROP INDEX CONCURRENTLY IF EXISTS "outbox_pending_kind_idx";--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "outbox_pending_kind_idx" ON "outbox" USING btree ("kind","next_attempt_at") WHERE "outbox"."status" = 'pending';
