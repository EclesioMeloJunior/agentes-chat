CREATE TABLE "agent_plugins" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"plugin" text NOT NULL,
	"machine_id" uuid,
	"status" text DEFAULT 'installing' NOT NULL,
	"step" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"account" text,
	"error" text,
	"connection_id" uuid,
	"vault_item_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"version" text,
	"token_hash" text,
	"installed_by_user_id" text,
	"lease_until" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_plugins" ADD CONSTRAINT "agent_plugins_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_plugins" ADD CONSTRAINT "agent_plugins_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_plugins" ADD CONSTRAINT "agent_plugins_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_plugins" ADD CONSTRAINT "agent_plugins_installed_by_user_id_users_id_fk" FOREIGN KEY ("installed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_plugins_agent_id_plugin_index" ON "agent_plugins" USING btree ("agent_id","plugin");--> statement-breakpoint
CREATE INDEX "agent_plugins_org_id_index" ON "agent_plugins" USING btree ("org_id");