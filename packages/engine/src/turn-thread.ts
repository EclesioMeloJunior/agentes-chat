import type { PubSub } from "@agenteschat/adapters";
import { type Executor, rowsOf, sql } from "@agenteschat/db";
import { publishChannelEvent } from "./events";
import { FOLLOW_UP_JOB } from "./follow-through";

/**
 * A run that answered in a thread of its own (`reply_in_thread`: under the message that asked it in a channel that
 * replies in threads, ADR 0214) ended done, and nothing there waits: no run at work or waiting, no open question, no
 * pending approval, no open request to another agent, no return (`follow_up`) still to come. The thread closes itself,
 * as "Fechar" does but by nobody (`closed_by` null), and anyone's reply reopens it. A thread a person started with
 * "Responder" is never the run's own (its runs answer there without `reply_in_thread`), nor is a mission's, a work's or
 * a background run's. The apps hear it at once. Returns the thread that closed.
 */
export async function closeDoneTurnThread(
  db: Executor,
  pubsub: PubSub | undefined,
  runId: string,
): Promise<{ channelId: string; threadId: string } | null> {
  const [row] = rowsOf<{ channel_id: string; root_message_id: string }>(
    await db.execute(sql`with r as (
        select r.org_id, r.channel_id, r.thread_root_id from agent_runs r
        join channels c on c.id = r.channel_id and c.kind = 'channel'
        where r.id = ${runId}::uuid and r.status = 'done' and r.reply_in_thread and r.work_id is null
          and not r.background
      ), quiet as (
        select r.* from r
        where exists (select 1 from messages t where t.org_id = r.org_id and t.channel_id = r.channel_id
            and t.thread_id = r.thread_root_id and t.deleted_at is null)
          and not exists (select 1 from agent_runs o where o.org_id = r.org_id and o.thread_root_id = r.thread_root_id
            and o.id <> ${runId}::uuid and o.status in ('queued', 'running', 'waiting_approval', 'waiting_input'))
          and not exists (select 1 from agent_questions q where q.org_id = r.org_id and q.thread_id = r.thread_root_id
            and q.status = 'open' and q.expires_at > now())
          and not exists (select 1 from approvals a where a.org_id = r.org_id and a.thread_root_id = r.thread_root_id
            and a.status = 'pending')
          and not exists (select 1 from agent_consultations hc join agent_runs ar on ar.id = hc.asker_run_id
            where hc.org_id = r.org_id and hc.status = 'open' and ar.org_id = r.org_id
              and ar.thread_root_id = r.thread_root_id)
          and not exists (select 1 from messages fm where fm.org_id = r.org_id and fm.channel_id = r.channel_id
            and fm.thread_id = r.thread_root_id and fm.meta->'notice'->>'kind' = 'follow_up'
            and exists (select 1 from outbox o where o.kind = ${FOLLOW_UP_JOB} and o.status in ('pending', 'processing')
              and o.payload->>'messageId' = fm.id::text))
      )
      insert into threads (id, org_id, channel_id, root_message_id, state, closed_at)
      select gen_random_uuid(), org_id, channel_id, thread_root_id, 'closed', now() from quiet
      on conflict (org_id, root_message_id) do update set state = 'closed', closed_by = null, closed_at = now(),
        resolved_suggested_at = null, updated_at = now()
        where threads.state = 'open'
      returning channel_id, root_message_id`),
  );
  if (!row) return null;
  const closed = { channelId: row.channel_id, threadId: row.root_message_id };
  if (pubsub)
    await publishChannelEvent(pubsub, { type: "thread.updated", ...closed, change: "closed", state: "closed" });
  return closed;
}
