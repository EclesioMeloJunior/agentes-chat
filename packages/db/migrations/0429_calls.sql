CREATE TABLE "call_participants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"user_id" text,
	"agent_id" uuid,
	"state" text NOT NULL,
	"voice" text,
	"invited_by_user_id" text,
	"joined_at" timestamp with time zone,
	"left_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "call_participants_who" CHECK (("call_participants"."kind" = 'person') = ("call_participants"."user_id" is not null) and ("call_participants"."kind" = 'agent') = ("call_participants"."agent_id" is not null)),
	CONSTRAINT "call_participants_kind" CHECK ("call_participants"."kind" in ('person', 'agent')),
	CONSTRAINT "call_participants_state" CHECK ("call_participants"."state" in ('ringing', 'joining', 'in', 'left', 'declined', 'missed')),
	CONSTRAINT "call_participants_voice" CHECK ("call_participants"."voice" in ('on', 'capped'))
);
--> statement-breakpoint
CREATE TABLE "call_utterances" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	"speaker" text NOT NULL,
	"user_id" text,
	"agent_id" uuid,
	"start_ms" integer NOT NULL,
	"end_ms" integer NOT NULL,
	"text" text NOT NULL,
	"lang" text,
	CONSTRAINT "call_utterances_callId_speaker_startMs_unique" UNIQUE("call_id","speaker","start_ms")
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"state" text DEFAULT 'live' NOT NULL,
	"started_by_user_id" text,
	"started_by_agent_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"had_agent" boolean DEFAULT false NOT NULL,
	"recap_message_id" uuid,
	CONSTRAINT "calls_orgId_id_unique" UNIQUE("org_id","id"),
	CONSTRAINT "calls_state" CHECK ("calls"."state" in ('live', 'ended')),
	CONSTRAINT "calls_end_reason" CHECK ("calls"."end_reason" in ('empty', 'idle', 'service', 'deleted', 'stale'))
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "voice_id" text;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "call_look" text DEFAULT 'calm' NOT NULL;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "voice" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_utterances" ADD CONSTRAINT "call_utterances_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_utterances" ADD CONSTRAINT "call_utterances_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_utterances" ADD CONSTRAINT "call_utterances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_utterances" ADD CONSTRAINT "call_utterances_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_started_by_agent_id_agents_id_fk" FOREIGN KEY ("started_by_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_org_id_channel_id_channels_org_id_id_fk" FOREIGN KEY ("org_id","channel_id") REFERENCES "public"."channels"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "call_participants_person" ON "call_participants" USING btree ("call_id","user_id") WHERE "call_participants"."kind" = 'person';--> statement-breakpoint
CREATE UNIQUE INDEX "call_participants_agent" ON "call_participants" USING btree ("call_id","agent_id") WHERE "call_participants"."kind" = 'agent';--> statement-breakpoint
CREATE INDEX "call_utterances_call_id_start_ms_index" ON "call_utterances" USING btree ("call_id","start_ms");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_one_live" ON "calls" USING btree ("channel_id") WHERE "calls"."state" = 'live';--> statement-breakpoint
CREATE INDEX "calls_org_id_state_index" ON "calls" USING btree ("org_id","state");--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_call_look" CHECK ("agents"."call_look" in ('calm', 'natural', 'expressive'));