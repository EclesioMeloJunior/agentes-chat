CREATE TABLE "call_recordings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	"state" text NOT NULL,
	"started_by_user_id" text,
	"stopped_by_user_id" text,
	"stop_reason" text,
	"fail_reason" text,
	"token_hash" text,
	"captions" boolean DEFAULT true NOT NULL,
	"theme" text DEFAULT 'dark' NOT NULL,
	"locale" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"duration_ms" integer,
	"size_bytes" bigint,
	"storage_config_id" uuid,
	"blob_key" text,
	"artifact_id" uuid,
	"message_id" uuid,
	CONSTRAINT "call_recordings_state" CHECK ("call_recordings"."state" in ('starting', 'recording', 'processing', 'ready', 'failed')),
	CONSTRAINT "call_recordings_stop_reason" CHECK ("call_recordings"."stop_reason" in ('person', 'call_ended', 'max_length')),
	CONSTRAINT "call_recordings_fail_reason" CHECK ("call_recordings"."fail_reason" in ('no_start', 'recorder', 'upload', 'disk', 'storage')),
	CONSTRAINT "call_recordings_theme" CHECK ("call_recordings"."theme" in ('light', 'dark'))
);
--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_stopped_by_user_id_users_id_fk" FOREIGN KEY ("stopped_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_artifact_id_artifacts_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_recordings" ADD CONSTRAINT "call_recordings_org_id_call_id_calls_org_id_id_fk" FOREIGN KEY ("org_id","call_id") REFERENCES "public"."calls"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "call_recordings_one_live" ON "call_recordings" USING btree ("call_id") WHERE "call_recordings"."state" in ('starting', 'recording');--> statement-breakpoint
CREATE INDEX "call_recordings_org_id_call_id_index" ON "call_recordings" USING btree ("org_id","call_id");--> statement-breakpoint
-- `record_calls` (recording a call) joins every role that may post, so nothing changes until an admin turns it off.
UPDATE "org_roles" SET "permissions" = array_append("permissions", 'record_calls')
WHERE 'post' = ANY("permissions") AND NOT ('record_calls' = ANY("permissions"));
