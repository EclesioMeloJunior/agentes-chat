import type { Database, SQL } from "@agenteschat/db";

type Rendered = { dialect: { sqlToQuery(q: SQL): { sql: string; params: unknown[] } } };

/**
 * Makes `db`'s transactions find the advisory lock on `key` held by another transaction (`tryXactLock` gets false):
 * PGlite is one session, whose own advisory locks never block it. With `looks`, only that many looks find it held.
 * Returns the restore.
 */
export function lockHeldElsewhere(db: Database, key: string, looks = Number.POSITIVE_INFINITY) {
  let left = looks;
  const transaction = db.transaction;
  db.transaction = ((fn: (tx: Database) => Promise<unknown>, config?: unknown) =>
    transaction.call(
      db,
      (tx) => {
        const execute = tx.execute;
        tx.execute = ((q: SQL) => {
          const { sql, params } = (tx as unknown as Rendered).dialect.sqlToQuery(q);
          if (sql.includes("pg_try_advisory_xact_lock") && params[0] === key && left-- > 0)
            return Promise.resolve({ rows: [{ ok: false }] });
          return execute.call(tx, q);
        }) as typeof tx.execute;
        return fn(tx as unknown as Database);
      },
      config as Parameters<typeof transaction>[1],
    )) as typeof db.transaction;
  return () => {
    db.transaction = transaction;
  };
}
