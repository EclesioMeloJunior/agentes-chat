-- Where a person's own place of the right hand is (ADR 0175, amendment of 2026-12-02): a computer they connected, or
-- null for the workspace's own.
ALTER TABLE "right_hand_seats" ADD COLUMN "machine_id" uuid;--> statement-breakpoint
ALTER TABLE "right_hand_seats" ADD CONSTRAINT "right_hand_seats_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE set null ON UPDATE no action;