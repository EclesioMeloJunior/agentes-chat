import { type Database, rowsOf, sql } from "@agenteschat/db";
import { caches } from "./cache";
import { cutText } from "./format";
import { accountInUse } from "./standing";

/** Up to this many people are named in every prompt; past it, those marked come first. */
export const PEOPLE_IN_PROMPT = 15;
/** How far back in the agent's audit log `peopleHere` looks for the DMs it sent for the person. */
const SENT_DMS_SCAN = 5000;

export type PersonHere = { name: string; handle: string | null; lastAt: Date | null; total: number };

/**
 * The workspace's people as "# People here" names them, at most `PEOPLE_IN_PROMPT`, each row carrying how many there
 * are. Only accounts in use, as `findMember` finds them; names and handles only, never what was said.
 * `knower`: the person reading the run alone (in their own DM with the agent). Marked, and listed first, are only the
 * people the agent DMed at their request (`send_dm`'s audit row): whom else the agent talks to is never shown, since
 * nobody but the other person sees that DM, not even an admin.
 */
export function peopleHere(db: Database, orgId: string, agentId: string, knower: string | null): Promise<PersonHere[]> {
  return caches.agents.getOrLoad(`${orgId}:${agentId}:people:${knower ?? ""}`, async () => {
    const rows = rowsOf<{
      name: string;
      handle: string | null;
      last_at: string | Date | null;
      total: number | string;
    }>(
      // ponytail: only the agent's last SENT_DMS_SCAN audit rows (every tool call is one); a DM sent before them is
      // unmarked. An index on (actor_id, action) lifts that if it matters.
      await db.execute(sql`with sent as (${
        knower
          ? sql`select a.details->>'toUserId' as user_id, max(a.created_at) as last_at
            from (select details, action, created_at from audit_log
              where org_id = ${orgId}::uuid and actor_type = 'agent' and actor_id = ${agentId}
              order by id desc limit ${SENT_DMS_SCAN}) a
            where a.action = 'message.sent_dm' and a.details->>'requesterUserId' = ${knower}
            group by 1`
          : sql`select null::text as user_id, null::timestamptz as last_at where false`
      })
        select users.name, om.handle, sent.last_at, count(*) over () as total
        from organization_members om
        join users on users.id = om.user_id
        left join sent on sent.user_id = om.user_id
        where om.org_id = ${orgId}::uuid and ${accountInUse}
        order by sent.last_at desc nulls last, om.created_at
        limit ${PEOPLE_IN_PROMPT}`),
    );
    return rows.map((r) => ({
      name: r.name,
      handle: r.handle,
      lastAt: r.last_at ? new Date(r.last_at) : null,
      total: Number(r.total),
    }));
  }) as Promise<PersonHere[]>;
}

const personLine = (p: PersonHere) => {
  const dm = p.lastAt ? `your DM, last written for this person ${p.lastAt.toISOString().slice(0, 10)}` : "";
  const marks = [p.handle ? `@${p.handle}` : "", dm].filter(Boolean);
  return `${cutText(p.name, 60)}${marks.length > 0 ? ` (${marks.join("; ")})` : ""}`;
};

/**
 * "# People here" for the system prompt, beside "# Your team": the workspace's people by name and @handle, marked
 * where the agent already DMed them for this person, so a person named only by a pronoun is found among them.
 */
export function peoplePrompt(people: PersonHere[]) {
  const total = people[0]?.total ?? 0;
  if (total === 0) return "";
  const names = people.map(personLine).join(", ");
  const list =
    total > people.length
      ? `${people.length} of the ${total} people in this workspace: ${names}. \`send_dm\` finds anyone else by name.`
      : `People in this workspace: ${names}.`;
  return `# People here\n${list}\nA person meant without a name ("her", "him", "ela", "ele") is one of them: someone in this conversation, else someone you already have a DM with. Ask who only when more than one fits.`;
}
