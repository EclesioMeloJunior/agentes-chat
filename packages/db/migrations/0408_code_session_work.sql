-- Code sessions (ADR 0215 §3, §15–§18): the phones a session shows, the run that changes its files, the conversation that last pushed, what its worktree started from, the commit keeping uncommitted work at close, how many conversations it has; and a device request asked in a session.
ALTER TABLE "code_sessions" ADD COLUMN "devices" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "code_sessions" ADD COLUMN "writer_run_id" uuid;--> statement-breakpoint
ALTER TABLE "code_sessions" ADD COLUMN "push_thread_id" uuid;--> statement-breakpoint
ALTER TABLE "code_sessions" ADD COLUMN "base_from" text;--> statement-breakpoint
ALTER TABLE "code_sessions" ADD COLUMN "saved_sha" text;--> statement-breakpoint
ALTER TABLE "code_sessions" ADD COLUMN "conversations" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "device_access_requests" ADD COLUMN "code_session_id" uuid;--> statement-breakpoint
CREATE INDEX "device_access_requests_org_id_code_session_id_index" ON "device_access_requests" USING btree ("org_id","code_session_id");