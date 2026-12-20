import { afterEach, beforeEach, expect, test } from "bun:test";
import { type Database, eq, rowsOf, schema, sql } from "../src";
import { createTestDatabase } from "./pglite";

/**
 * The code session's work (ADR 0215 §3, §15–§18): its phones, the run that changes its files, the conversation that
 * last pushed, what its worktree started from, what closing kept, how many conversations it has; and a device request
 * asked in a session, found by that session.
 */

let db: Database;
let close: () => Promise<void>;
beforeEach(async () => {
  ({ db, close } = await createTestDatabase());
});
afterEach(() => close());

interface Column {
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

const columnsOf = async (table: string, names: string[]) =>
  rowsOf<Column>(
    await db.execute(sql`select column_name, data_type, is_nullable, column_default from information_schema.columns
      where table_schema = 'public' and table_name = ${table}
        and column_name in (${sql.join(
          names.map((n) => sql`${n}`),
          sql`, `,
        )})
      order by column_name`),
  );

test("code_sessions gains its work's columns, with the phones and the conversations filled for every row", async () => {
  const columns = await columnsOf("code_sessions", [
    "devices",
    "writer_run_id",
    "push_thread_id",
    "base_from",
    "saved_sha",
    "conversations",
  ]);
  const by = new Map(columns.map((c) => [c.column_name, c]));
  expect([...by.keys()].sort()).toEqual(
    ["base_from", "conversations", "devices", "push_thread_id", "saved_sha", "writer_run_id"].sort(),
  );
  expect(by.get("devices")).toMatchObject({ data_type: "jsonb", is_nullable: "NO" });
  expect(by.get("devices")?.column_default).toContain("'[]'::jsonb");
  expect(by.get("conversations")).toMatchObject({ data_type: "smallint", is_nullable: "NO", column_default: "1" });
  for (const name of ["writer_run_id", "push_thread_id"])
    expect(by.get(name)).toMatchObject({ data_type: "uuid", is_nullable: "YES", column_default: null });
  for (const name of ["base_from", "saved_sha"])
    expect(by.get(name)).toMatchObject({ data_type: "text", is_nullable: "YES", column_default: null });
});

test("a session inserted without them reads no phones, one conversation and nothing else yet", async () => {
  const [org] = await db.insert(schema.organizations).values({ name: "Acme" }).returning();
  if (!org) throw new Error("no org");
  const [channel] = await db
    .insert(schema.channels)
    .values({ orgId: org.id, name: "code-1", kind: "code", visibility: "private" })
    .returning();
  const [agent] = await db
    .insert(schema.agents)
    .values({ orgId: org.id, name: "Dev", handle: "dev", model: "claude-sonnet-5-5" })
    .returning();
  if (!channel || !agent) throw new Error("no channel or agent");
  const [session] = await db
    .insert(schema.codeSessions)
    .values({
      orgId: org.id,
      channelId: channel.id,
      rootMessageId: crypto.randomUUID(),
      agentId: agent.id,
      repo: "acme/app",
      repoDir: "repos/acme/app",
      title: "Fix the login",
    })
    .returning();
  expect(session).toMatchObject({
    devices: [],
    writerRunId: null,
    pushThreadId: null,
    baseFrom: null,
    savedSha: null,
    conversations: 1,
  });
  // No foreign key: a run id that never existed is kept as given (whether it still holds is read from agent_runs).
  const runId = crypto.randomUUID();
  await db
    .update(schema.codeSessions)
    .set({ writerRunId: runId, baseFrom: "remote_cached" })
    .where(eq(schema.codeSessions.id, session?.id ?? ""));
  const [again] = await db
    .select()
    .from(schema.codeSessions)
    .where(eq(schema.codeSessions.id, session?.id ?? ""));
  expect(again).toMatchObject({ writerRunId: runId, baseFrom: "remote_cached" });
});

test("a device request carries the session it was asked in, indexed by workspace and session", async () => {
  const [column] = await columnsOf("device_access_requests", ["code_session_id"]);
  expect(column).toMatchObject({ data_type: "uuid", is_nullable: "YES" });
  const indexes = rowsOf<{ indexdef: string }>(
    await db.execute(sql`select indexdef from pg_indexes
      where schemaname = 'public' and tablename = 'device_access_requests'
        and indexname = 'device_access_requests_org_id_code_session_id_index'`),
  );
  expect(indexes).toHaveLength(1);
  expect(indexes[0]?.indexdef).toContain("(org_id, code_session_id)");
});
