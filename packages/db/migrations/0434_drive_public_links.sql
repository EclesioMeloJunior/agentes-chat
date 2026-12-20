CREATE TABLE "drive_public_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"link_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drive_public_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"artifact_id" uuid,
	"folder_id" uuid,
	"created_by" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drive_public_links_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "drive_public_items" ADD CONSTRAINT "drive_public_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_items" ADD CONSTRAINT "drive_public_items_link_id_drive_public_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."drive_public_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_items" ADD CONSTRAINT "drive_public_items_artifact_id_artifacts_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_links" ADD CONSTRAINT "drive_public_links_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_links" ADD CONSTRAINT "drive_public_links_artifact_id_artifacts_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_links" ADD CONSTRAINT "drive_public_links_folder_id_drive_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."drive_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drive_public_links" ADD CONSTRAINT "drive_public_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "drive_public_items_link_id_artifact_id_index" ON "drive_public_items" USING btree ("link_id","artifact_id");--> statement-breakpoint
CREATE INDEX "drive_public_items_org_id_artifact_id_index" ON "drive_public_items" USING btree ("org_id","artifact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drive_public_links_org_id_artifact_id_index" ON "drive_public_links" USING btree ("org_id","artifact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drive_public_links_org_id_folder_id_index" ON "drive_public_links" USING btree ("org_id","folder_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drive_public_links_root" ON "drive_public_links" USING btree ("org_id") WHERE "drive_public_links"."artifact_id" is null and "drive_public_links"."folder_id" is null;--> statement-breakpoint
CREATE INDEX "drive_public_links_expires_at_index" ON "drive_public_links" USING btree ("expires_at");