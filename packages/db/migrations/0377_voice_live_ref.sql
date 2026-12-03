ALTER TABLE "voice_clips" ADD COLUMN "live_ref" jsonb;--> statement-breakpoint
ALTER TABLE "voice_clips" ADD COLUMN "open_thread" boolean DEFAULT false NOT NULL;