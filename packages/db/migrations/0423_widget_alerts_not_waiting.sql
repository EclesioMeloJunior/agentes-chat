-- Widget alerts are unread notices, never "Waiting on you" (ADR 0135 §6): open ones made before keep no waiting flag,
-- since a new alert merging into its row never clears it.
UPDATE "notifications" SET "waiting" = false WHERE "kind" = 'widget_alert' AND "waiting" AND "done_at" IS NULL;
