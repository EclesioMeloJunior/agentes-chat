-- ADR 0085 addendum of 2026-12-02: `dm_agents` (writing to agents in DMs) splits off `talk_to_agents`. Every role
-- that talks to agents gains it, so nothing changes until an admin turns it off.
UPDATE "org_roles" SET "permissions" = array_append("permissions", 'dm_agents')
WHERE 'talk_to_agents' = ANY("permissions") AND NOT ('dm_agents' = ANY("permissions"));
