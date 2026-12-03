-- A person asks to talk to an agent whose audience leaves them out, from the message that named it; who owns or
-- manages the agent lets it answer once, always, or not.
CREATE TABLE "agent_talk_asks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"requester_user_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by_user_id" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_talk_asks_messageId_agentId_unique" UNIQUE("message_id","agent_id")
);
--> statement-breakpoint
ALTER TABLE "agent_talk_asks" ADD CONSTRAINT "agent_talk_asks_requester_user_id_users_id_fk" FOREIGN KEY ("requester_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_talk_asks" ADD CONSTRAINT "agent_talk_asks_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_talk_asks" ADD CONSTRAINT "agent_talk_asks_org_id_agent_id_agents_org_id_id_fk" FOREIGN KEY ("org_id","agent_id") REFERENCES "public"."agents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_talk_asks_org_id_channel_id_index" ON "agent_talk_asks" USING btree ("org_id","channel_id");