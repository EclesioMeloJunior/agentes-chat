import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Websites' icons as the apps show them beside a link, a login or a browser (ADR 0278 §9), one row per registrable
 * domain. Shared by every workspace and says nothing of who asked, so no `org_id`.
 */
export const siteIcons = pgTable(
  "site_icons",
  {
    /** `siteDomain`'s answer: lower case, never a full host. */
    domain: text().primaryKey(),
    /** A small WebP in base64 (`siteIconPicture`); null: none found yet. */
    image: text(),
    /** Where the site keeps it and what it answered with it: the next look is a conditional request. */
    iconUrl: text(),
    etag: text(),
    lastModified: text(),
    /** Looks in a row that found nothing: each waits longer for the next. */
    misses: integer().notNull().default(0),
    /** The last look; null: none yet, so it goes first. */
    checkedAt: timestamp({ withTimezone: true }),
    /** When the next look is due, moved ahead by whoever takes it, so one process looks at a time; null: no more looks. */
    dueAt: timestamp({ withTimezone: true }).defaultNow(),
    /** The last time a person or an agent's work named the site: past a month it gets no more looks. */
    wantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.dueAt), index().on(t.wantedAt)],
);
