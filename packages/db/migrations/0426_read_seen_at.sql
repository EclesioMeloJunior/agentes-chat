-- Mark as unread moves a read back: how far its person had read stays here, so the other people's "Visto" never goes back.
ALTER TABLE "channel_reads" ADD COLUMN "seen_at" timestamp with time zone;
