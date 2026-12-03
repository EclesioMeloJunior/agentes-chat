-- An agent that already finished work is in use: its setup checklist shows nowhere, to nobody. New runs mark it as
-- they finish; this marks the ones that worked before. The right hand's first run keeps its own rows.
UPDATE "agents" a SET "setup" = a."setup" || '{"used": true}'::jsonb
WHERE a."setup" IS NOT NULL
  AND a."builtin" IS NULL
  AND NOT (a."setup" ? 'used')
  AND EXISTS (
    SELECT 1 FROM "agent_runs" r
    WHERE r."org_id" = a."org_id" AND r."agent_id" = a."id" AND r."status" = 'done'
  );
