import { expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import postgres from "postgres";
import { createDatabase, type Database, rowsOf, untimedTransaction } from "../src/client";

const timeouts = { statementMs: 60_000, lockMs: 10_000, idleInTransactionMs: 60_000 };

test("the server's pool starts its sessions with its timeouts; its LISTEN connection and scripts' pools without", async () => {
  // postgres.js connects on the first query: none is sent here.
  const pool = createDatabase({ url: "postgres://u:p@127.0.0.1:1/x", poolMax: 1, timeouts });
  const script = createDatabase({ url: "postgres://u:p@127.0.0.1:1/x", poolMax: 1 });
  const listen = pool.listenClient?.();
  try {
    expect(pool.client?.options.connection).toMatchObject({
      statement_timeout: 60_000,
      lock_timeout: 10_000,
      idle_in_transaction_session_timeout: 60_000,
    });
    for (const options of [script.client?.options.connection, listen?.options.connection]) {
      expect(options).not.toHaveProperty("statement_timeout");
      expect(options).not.toHaveProperty("lock_timeout");
      expect(options).not.toHaveProperty("idle_in_transaction_session_timeout");
    }
  } finally {
    await Promise.all([pool.close(), script.close(), listen?.end()]);
  }
});

test("an untimed transaction lifts the statement timeout for itself alone", async () => {
  const pg = new PGlite();
  const db = drizzlePglite(pg) as unknown as Database;
  const shown = async (on: Pick<Database, "execute">) =>
    rowsOf<{ statement_timeout: string }>(await on.execute(sql`show statement_timeout`))[0]?.statement_timeout;
  try {
    await db.execute(sql`set statement_timeout = '5s'`);
    expect(await untimedTransaction(db, shown)).toBe("0");
    expect(await shown(db)).toBe("5s");
  } finally {
    await pg.close();
  }
});

/** A real server only (`TEST_DATABASE_URL`): PGlite is one session, and runs no timers. */
const server = process.env.TEST_DATABASE_URL;
const LOCK = 4_242_099;

test.skipIf(!server)("a stuck lock wait, a long statement and an idle transaction end in errors", async () => {
  const short = { statementMs: 300, lockMs: 200, idleInTransactionMs: 300 };
  const { client, db, close } = createDatabase({ url: server as string, poolMax: 2, timeouts: short });
  const holder = postgres(server as string, { max: 1, onnotice: () => {} });
  try {
    const pool = client as postgres.Sql;
    await holder`select pg_advisory_lock(${LOCK}::bigint)`;
    // lock_not_available, not a wait as long as the holder's.
    await expect(pool`select pg_advisory_lock(${LOCK}::bigint)`).rejects.toMatchObject({ code: "55P03" });
    // query_canceled.
    await expect(pool`select pg_sleep(5)`).rejects.toMatchObject({ code: "57014" });
    // The session ends, and with it the transaction and its locks.
    await expect(
      pool.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(${LOCK + 1}::bigint)`;
        await Bun.sleep(1000);
        await tx`select 1`;
      }),
    ).rejects.toThrow();
    const [free] = await holder`select pg_try_advisory_lock(${LOCK + 1}::bigint) as ok`;
    expect(free?.ok).toBe(true);
    // The pool goes on with new connections, and an untimed transaction runs past the statement timeout.
    expect((await pool`select 1 as n`)[0]?.n).toBe(1);
    await untimedTransaction(db, (tx) => tx.execute(sql`select pg_sleep(0.6)`));
  } finally {
    await holder.end({ timeout: 5 });
    await close();
  }
});
