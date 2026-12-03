-- The agent's notebook (ADR 0167, addendum of 2026-12-02): one row per saved version, the newest is the page.
CREATE TABLE "agent_notebook_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"user_id" text,
	"content" text NOT NULL,
	"run_id" uuid,
	"trigger_message_id" uuid,
	"edited_by_user_id" text,
	"from_outside" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_notebook_versions" ADD CONSTRAINT "agent_notebook_versions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_notebook_versions" ADD CONSTRAINT "agent_notebook_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_notebook_versions" ADD CONSTRAINT "agent_notebook_versions_org_id_agent_id_agents_org_id_id_fk" FOREIGN KEY ("org_id","agent_id") REFERENCES "public"."agents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_notebook_versions_org_id_agent_id_user_id_created_at_index" ON "agent_notebook_versions" USING btree ("org_id","agent_id","user_id","created_at");