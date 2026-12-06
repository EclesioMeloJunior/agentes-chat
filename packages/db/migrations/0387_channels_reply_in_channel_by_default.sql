ALTER TABLE "channels" ALTER COLUMN "reply_in_threads" SET DEFAULT false;--> statement-breakpoint
UPDATE "channels" SET "reply_in_threads" = false WHERE "kind" = 'channel' AND "reply_in_threads";
