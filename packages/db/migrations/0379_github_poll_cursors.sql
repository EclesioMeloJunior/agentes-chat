-- Where the GitHub poller left off per repository and stream, on a server GitHub's webhook doesn't reach (ADR 0156).
CREATE TABLE "github_poll_cursors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo" text NOT NULL,
	"stream" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"etag" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_poll_cursors_orgId_repo_stream_unique" UNIQUE("org_id","repo","stream")
);
--> statement-breakpoint
ALTER TABLE "github_poll_cursors" ADD CONSTRAINT "github_poll_cursors_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;