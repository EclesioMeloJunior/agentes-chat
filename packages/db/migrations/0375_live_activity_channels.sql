-- Live Activities on broadcast channels (ADR 0210 addendum of 2026-12-01): the channel each activity listens on, whether
-- the phone takes one, and the channels this server keeps open until they are closed at Apple.
CREATE TABLE "live_activity_channels" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text,
	"apns_sandbox" boolean DEFAULT false NOT NULL,
	"relay_instance_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"close_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "live_activity_devices" ADD COLUMN "channel_id" text;--> statement-breakpoint
ALTER TABLE "live_activity_devices" ADD COLUMN "broadcast" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "live_activity_channels_close_at_index" ON "live_activity_channels" USING btree ("close_at");--> statement-breakpoint
CREATE INDEX "live_activity_channels_relay_instance_id_index" ON "live_activity_channels" USING btree ("relay_instance_id");