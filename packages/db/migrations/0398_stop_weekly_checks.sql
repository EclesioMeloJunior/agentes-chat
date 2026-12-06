-- The right hand's model-written weekly check (a routine `propose_team` added with `weekly_check`) came minutes apart
-- from its built-in weekly card, and asked for numbers its tools never gave. The card is the one weekly message now:
-- each active check stops, and its creator is told once in their DM with the right hand (`lodi.weekly_check_stopped`,
-- packages/engine/src/team-week.ts). Only routines whose instructions are the check's own text, word for word: one a
-- person wrote or edited stays.
INSERT INTO "outbox" ("id", "org_id", "kind", "payload", "dedupe_key", "max_attempts")
SELECT gen_random_uuid(), r."org_id", 'lodi.weekly_check_stopped', jsonb_build_object('userId', r."created_by_user_id"),
  'lodi.weekly_check_stopped:' || r."org_id" || ':' || r."created_by_user_id", 8
FROM "routines" r
JOIN "agents" a ON a."id" = r."agent_id" AND a."builtin" = 'right_hand'
WHERE r."active" AND r."deleted_at" IS NULL AND r."created_by_user_id" IS NOT NULL
  AND r."prompt" IN (
    'Write this week''s check of the team for the person in this conversation, in their language: four numbers (runs, failed runs, approvals waiting, questions nobody answered), what worked, then one fix per problem (an agent stuck or in no channel, a budget near its limit, a request made by hand more than once), each as one of your cards. When there is nothing to say, write one short line.',
    'Write this week''s look at how their agents did for the person in this conversation, in their language: four numbers (runs, failed runs, approvals waiting, questions nobody answered), what worked, then one fix per problem (an agent stuck, a budget near its limit, something they asked for by hand more than once), each as one of your cards. When there is nothing to say, write one short line.'
  )
GROUP BY r."org_id", r."created_by_user_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "routines" r SET "active" = false, "updated_at" = now()
FROM "agents" a
WHERE a."id" = r."agent_id" AND a."builtin" = 'right_hand'
  AND r."active" AND r."deleted_at" IS NULL
  AND r."prompt" IN (
    'Write this week''s check of the team for the person in this conversation, in their language: four numbers (runs, failed runs, approvals waiting, questions nobody answered), what worked, then one fix per problem (an agent stuck or in no channel, a budget near its limit, a request made by hand more than once), each as one of your cards. When there is nothing to say, write one short line.',
    'Write this week''s look at how their agents did for the person in this conversation, in their language: four numbers (runs, failed runs, approvals waiting, questions nobody answered), what worked, then one fix per problem (an agent stuck, a budget near its limit, something they asked for by hand more than once), each as one of your cards. When there is nothing to say, write one short line.'
  );
