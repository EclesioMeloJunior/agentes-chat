ALTER TABLE "calls" ADD COLUMN "stage_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "stage_file_id" uuid;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_stage_agent_id_agents_id_fk" FOREIGN KEY ("stage_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_stage_file_id_artifacts_id_fk" FOREIGN KEY ("stage_file_id") REFERENCES "public"."artifacts"("id") ON DELETE set null ON UPDATE no action;