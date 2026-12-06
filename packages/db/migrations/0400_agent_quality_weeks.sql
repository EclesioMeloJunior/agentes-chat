CREATE TABLE "agent_quality_weeks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"week" date NOT NULL,
	"numbers" jsonb NOT NULL,
	"flag" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_quality_weeks_agentId_week_unique" UNIQUE("agent_id","week")
);
--> statement-breakpoint
ALTER TABLE "agent_quality_weeks" ADD CONSTRAINT "agent_quality_weeks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_quality_weeks" ADD CONSTRAINT "agent_quality_weeks_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_quality_weeks_org_id_created_at_index" ON "agent_quality_weeks" USING btree ("org_id","created_at");