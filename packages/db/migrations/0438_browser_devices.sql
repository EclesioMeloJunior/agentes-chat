CREATE UNLOGGED TABLE "browser_device_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"command" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"reply" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "browser_device_calls_deviceId_unique" UNIQUE("device_id")
);
--> statement-breakpoint
CREATE TABLE "browser_device_grants" (
	"org_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	CONSTRAINT "browser_device_grants_org_id_device_id_agent_id_pk" PRIMARY KEY("org_id","device_id","agent_id")
);
--> statement-breakpoint
CREATE TABLE "browser_devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"token_hash" text NOT NULL,
	"pair_expires_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"paused" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_devices_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "browser_devices_orgId_id_unique" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "browser_device_calls" ADD CONSTRAINT "browser_device_calls_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_device_calls" ADD CONSTRAINT "browser_calls_grant_fk" FOREIGN KEY ("org_id","device_id","agent_id") REFERENCES "public"."browser_device_grants"("org_id","device_id","agent_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_device_grants" ADD CONSTRAINT "browser_grants_device_fk" FOREIGN KEY ("org_id","device_id") REFERENCES "public"."browser_devices"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_device_grants" ADD CONSTRAINT "browser_device_grants_org_id_agent_id_agents_org_id_id_fk" FOREIGN KEY ("org_id","agent_id") REFERENCES "public"."agents"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_devices" ADD CONSTRAINT "browser_devices_owner_fk" FOREIGN KEY ("org_id","owner_user_id") REFERENCES "public"."organization_members"("org_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "browser_device_calls_expires_at_index" ON "browser_device_calls" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "browser_device_grants_org_id_agent_id_index" ON "browser_device_grants" USING btree ("org_id","agent_id");--> statement-breakpoint
CREATE INDEX "browser_devices_org_id_owner_user_id_index" ON "browser_devices" USING btree ("org_id","owner_user_id");--> statement-breakpoint
CREATE INDEX "browser_devices_pair_expires_at_index" ON "browser_devices" USING btree ("pair_expires_at");