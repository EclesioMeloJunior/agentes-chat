CREATE TABLE "site_icons" (
	"domain" text PRIMARY KEY NOT NULL,
	"image" text,
	"icon_url" text,
	"etag" text,
	"last_modified" text,
	"misses" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone,
	"due_at" timestamp with time zone DEFAULT now(),
	"wanted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "site_icons_due_at_index" ON "site_icons" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "site_icons_wanted_at_index" ON "site_icons" USING btree ("wanted_at");