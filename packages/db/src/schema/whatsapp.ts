import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { organizations } from "./tenancy";

/**
 * A workspace's WhatsApp accounts (ADR 0274, addendum on several accounts): each row is one phone linked as a
 * companion device. Its `id` is the name of its session in the WhatsApp service, which keeps the keys; nothing of the
 * phone is stored here but the name a person gave it. The account a workspace linked before this table has its
 * workspace's id as its own (the session's name then), so it stays paired.
 */
export const whatsappAccounts = pgTable(
  "whatsapp_accounts",
  {
    id: uuid()
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** What people and agents call it ("Ofertas", "Suporte"). */
    label: text().notNull(),
    /** The label without accents, case or punctuation: what a tool's `account` is matched against. */
    labelKey: text().notNull(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.orgId, t.labelKey), index().on(t.orgId, t.createdAt)],
);
