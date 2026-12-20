-- The tables and columns nothing reads any more leave the Drizzle schema here (its snapshot), but not the database:
-- the version still serving during a deploy or a rollback selects them by name. A later migration drops
-- channel_categories, forum_*, surface_page_links, channels.category_id, connector_tool_pins.pending_* and
-- changed_at, machines.spill_others, surface_links.pin_*, organization_invite_links.role and issues.assignee_*.
-- The inbox no longer hides this kind, which nothing has created since tool changes apply themselves (ADR 0117).
DELETE FROM "notifications" WHERE "kind" = 'connector_tool_changed';
