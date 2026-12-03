-- A computer-brain agent without "Run code" (`sandbox:run`) now thinks in the locked profile, with no shell or files of
-- its CLI's own (ADR 0252 addendum). Until now its CLI's shell ran whatever the grant said, so every such agent gets the
-- grant: what it can do today stays, and the lock applies to the ones people switch off from now on. The right hand's
-- tools are fixed in code, so it gets no row.
INSERT INTO "agent_scopes" ("id", "org_id", "agent_id", "connection_id", "scope", "created_at")
SELECT gen_random_uuid(), a."org_id", a."id", NULL, 'sandbox:run', now()
FROM "agents" a
WHERE a."deleted_at" IS NULL
  AND a."builtin" IS NULL
  AND a."brain" IN ('claude_code', 'codex', 'cursor', 'opencode', 'grok', 'antigravity', 'devin')
ON CONFLICT DO NOTHING;
