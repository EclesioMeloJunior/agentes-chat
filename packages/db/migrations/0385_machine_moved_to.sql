-- The machine a computer became when it was connected to another workspace (ADR 0025, amendment of 2026-12-02): the
-- old workspace says it left, and the computer can come back here as this row.
ALTER TABLE "machines" ADD COLUMN "moved_to_machine_id" uuid;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_moved_to_machine_id_machines_id_fk" FOREIGN KEY ("moved_to_machine_id") REFERENCES "public"."machines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "machines_moved_to" ON "machines" USING btree ("moved_to_machine_id") WHERE "machines"."moved_to_machine_id" is not null;