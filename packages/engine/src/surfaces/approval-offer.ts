import { createHash } from "node:crypto";
import { and, type Database, eq, isNull, schema } from "@agenteschat/db";
import { serverText } from "@agenteschat/i18n";
import type { AppLocale } from "@agenteschat/i18n/locale";
import { toolPrefixOfConnection } from "../connectors/connections";
import { exposedToolName } from "../connectors/mcp";
import { DELETE_BRANCHES_TOOL } from "../git/branches";
import { parseRepoRef } from "../git/hosts/refs";
import { parseMailDetail } from "../mail/preview";
import { isEmailAddress, normalizeAddress } from "../mail/text";
import { VAULT_WRITE_SCOPE } from "../tools/scopes";
import { effectiveColumns, type ItemRow, viewerSees } from "../vault/access";
import { vaultViewer, visibleItem } from "../vault/items";
import { VAULT_DELETE_TOOL } from "../vault/tools";
import { connectionOf, loadVault } from "../vault/views";

/**
 * The few approvals the outside chat surface shows with buttons (ADR 0226), and the text the person decides on. A
 * request is told by its exact tool and the kind of connection it belongs to, and each text is written here from the
 * arguments that decide what happens. Nothing reads arguments in general: no such reader can tell a value that says
 * what will happen from an id that only points at it. Whatever a writer below doesn't know leaves the request to the
 * app. Code and commands are never listed: they can call a script their text doesn't show.
 */

/** The most characters of that text: what a chat app shows whole above two buttons. */
export const SURFACE_APPROVAL_MAX = 900;
/** The most lines of it: a chat app folds a tall message, and near-empty lines make one out of few characters. */
export const SURFACE_APPROVAL_LINES = 20;

type Approval = typeof schema.approvals.$inferSelect;
type Params = Record<string, unknown>;

interface Offer {
  /** What it does and the service it does it on: a key of `surface.approval`, as a label below is (or a whole key). */
  title: string;
  /** One line each. An undefined value has no line, and one that isn't text leaves the request to the app. */
  fields: [label: string, value: unknown][];
  /** The one value that may take several lines. Always last, under its label: nothing it says can pass for a field. */
  text?: { label: string; value: unknown };
  /** Not shown, only hashed: what tells that the thing acted on changed since, where its text can stay the same. */
  version?: unknown;
}

/**
 * Controls (a line break among them), direction marks, characters that take no room or show as a blank, and marks drawn
 * over what is beside them (a strike through a word). Read after NFC, so an accented letter is a letter.
 */
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{M}\p{Default_Ignorable_Code_Point}\u2800\ufffc\u{1d159}]/u;
/** Longer than an indentation: what follows could sit out of sight. */
const LONG_SPACES = /[^\S\n]{17,}/;
/** More than one blank line in a row, whatever spaces they hold. */
const BLANK_LINES = /(?:[^\S\n]*\n){3,}/;
/** In a one-line value: room enough to wrap what follows onto a line of its own, or a space that isn't the plain one. */
const FIELD_SPACES = / {3}|[^\S ]/;
/** The blocks written right to left: their letters alone reorder what is beside them, with no direction mark. */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const ASCII = /^[\x20-\x7e]*$/;

function readable(value: unknown, lines = false): value is string {
  if (typeof value !== "string" || value.length > SURFACE_APPROVAL_MAX) return false;
  if (HIDDEN.test((lines ? value.replaceAll("\n", "") : value).normalize("NFC"))) return false;
  return lines
    ? !LONG_SPACES.test(value) && !BLANK_LINES.test(value)
    : !FIELD_SPACES.test(value) && !RIGHT_TO_LEFT.test(value);
}

/** A value something is found by, where a letter that looks like another names something else. */
const exact = (value: unknown) => (typeof value === "string" && !ASCII.test(value) ? null : value);

function written(locale: AppLocale, offer: Offer): string | null {
  const say = (key: string) => serverText(locale, key.includes(".") ? key : `surface.approval.${key}`);
  const line = (label: string, value: string) => serverText(locale, "approval.valueLine", { label, value });
  const out = [say(offer.title)];
  for (const [label, value] of offer.fields) {
    if (value === undefined) continue;
    if (!readable(value)) return null;
    out.push(line(say(label), value.trim() || say("empty")));
  }
  if (offer.text) {
    const { label, value } = offer.text;
    if (!readable(value, true) || !value.trim()) return null;
    out.push(line(say(label), "").trimEnd(), value.trim());
  }
  const text = out.join("\n");
  return text.length > SURFACE_APPROVAL_MAX || text.split("\n").length > SURFACE_APPROVAL_LINES ? null : text;
}

const knows = (params: Params, names: string[]) => Object.keys(params).every((name) => names.includes(name));

function mergeOffer(p: Params): Offer | null {
  if (!knows(p, ["owner", "repo", "pullNumber", "merge_method", "commit_title", "commit_message"])) return null;
  const { owner, repo, pullNumber } = p;
  const name = (v: unknown) => typeof v === "string" && /^[\w.-]+$/.test(v);
  if (!name(owner) || !name(repo) || !Number.isInteger(pullNumber)) return null;
  // Without one GitHub makes a merge commit.
  const method = p.merge_method ?? "merge";
  if (method !== "merge" && method !== "squash" && method !== "rebase") return null;
  return {
    title: "merge",
    fields: [
      ["pullRequest", `${owner}/${repo}#${pullNumber}`],
      ["method", method],
      ["commitTitle", p.commit_title],
      ["commitMessage", p.commit_message],
    ],
  };
}

function branchesOffer(p: Params): Offer | null {
  if (!knows(p, ["repo", "branches"]) || typeof p.repo !== "string") return null;
  const repo = parseRepoRef(p.repo);
  if (repo?.host !== "github" || !Array.isArray(p.branches) || p.branches.length === 0) return null;
  return {
    title: "deleteBranches",
    // A null, not an undefined: every item of the list gets its line or none does.
    fields: [["repository", repo.path], ...p.branches.map((b): [string, unknown] => ["branch", exact(b ?? null)])],
  };
}

const isAddress = (s: unknown): s is string =>
  typeof s === "string" && ASCII.test(s) && isEmailAddress(normalizeAddress(s));

/**
 * Addresses on one line, in the lowercase the email goes out with: a capital I passes for an l. Undefined with nothing
 * in the list, null when one isn't an address.
 */
function people(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(isAddress)) return null;
  return value.length > 0 ? value.map(normalizeAddress).join(", ") : undefined;
}

/** A new email from a mailbox of the workspace. Its From is the one the stored preview holds, never guessed. */
function emailOffer(row: Approval): Offer | null {
  const p = row.params;
  if (!/^mail_.+_send$/.test(row.tool)) return null;
  if (!knows(p, ["to", "cc", "bcc", "subject", "body", "from"])) return null;
  const preview = parseMailDetail(row.detail);
  if (!preview || preview.original || !isAddress(preview.from)) return null;
  return {
    title: "sendEmail",
    fields: [
      ["approval.email.from", normalizeAddress(preview.from)],
      ["approval.email.to", people(p.to) ?? null],
      ["approval.email.cc", people(p.cc)],
      ["approval.email.bcc", people(p.bcc)],
      ["approval.email.subject", p.subject ?? null],
    ],
    text: { label: "text", value: p.body },
  };
}

function vaultName(item: ItemRow): string {
  const about = [item.keyName, item.website, item.username].filter(Boolean).join(", ");
  return about ? `${item.title} (${about})` : item.title;
}

const UNSEEN = new RegExp(`${HIDDEN.source}|\\s`, "gu");
/** Two names with the same one read the same: case, spaces and characters that don't show set nothing apart. */
const asRead = (name: string) => name.normalize("NFKC").replace(UNSEEN, "").toLowerCase();

/**
 * The item by its name and what tells it from another of that name, as the person sees it in the Vault: one hidden
 * from them is not named to them here either. A contact has only its name, which says too little of who it is, and an
 * item that reads as another one of theirs could be either: both are decided in the app.
 */
async function vaultOffer(db: Database, userId: string, row: Approval): Promise<Offer | null> {
  const { id } = row.params;
  if (!knows(row.params, ["id"]) || typeof id !== "string") return null;
  const viewer = await vaultViewer(db, userId, row.orgId);
  const { item } = await visibleItem(db, row.orgId, id.trim(), viewer);
  if (item.kind === "contact") return null;
  const name = vaultName(item);
  const read = asRead(name);
  const vault = await loadVault(db, row.orgId);
  const twin = vault.items.some(
    (other) =>
      other.id !== item.id &&
      asRead(vaultName(other)) === read &&
      viewerSees(other.ownerUserId, effectiveColumns(other, connectionOf(vault, other)), viewer),
  );
  if (twin) return null;
  return { title: "deleteSecret", fields: [["name", name]], version: [item.updatedAt, item.secretVersion] };
}

async function offerOf(db: Database, userId: string, row: Approval): Promise<Offer | null> {
  // Approved ahead, it runs later and by itself: when is part of what is decided, and the app shows it.
  if (row.runAt) return null;
  if (!row.connectionId) {
    return row.tool === VAULT_DELETE_TOOL && row.scope === VAULT_WRITE_SCOPE ? vaultOffer(db, userId, row) : null;
  }
  const { connectorConnections, mailAccounts } = schema;
  const [connection] = await db
    .select()
    .from(connectorConnections)
    .where(
      and(
        eq(connectorConnections.orgId, row.orgId),
        eq(connectorConnections.id, row.connectionId),
        isNull(connectorConnections.revokedAt),
      ),
    );
  if (connection) {
    // A server connected by address names its own tools, and may name one as GitHub does.
    if (connection.connector !== "github") return null;
    if (row.tool === DELETE_BRANCHES_TOOL) return branchesOffer(row.params);
    const merge = exposedToolName(toolPrefixOfConnection(connection), "merge_pull_request");
    return row.tool === merge ? mergeOffer(row.params) : null;
  }
  const [mailbox] = await db
    .select({ id: mailAccounts.id })
    .from(mailAccounts)
    .where(
      and(eq(mailAccounts.orgId, row.orgId), eq(mailAccounts.id, row.connectionId), isNull(mailAccounts.revokedAt)),
    );
  return mailbox ? emailOffer(row) : null;
}

/**
 * `text`: what the person reads above the two buttons, in their language, which is all that approving `approvalId` does.
 * `hash` stands for what it says in any language, and for the version of what it acts on. Null when it isn't one of the
 * few requests listed here, or can't be read whole and plainly there. A failed read is a null too.
 */
export async function surfaceApprovalText(
  db: Database,
  userId: string,
  locale: AppLocale,
  approvalId: string,
): Promise<{ text: string; hash: string } | null> {
  try {
    const [row] = await db.select().from(schema.approvals).where(eq(schema.approvals.id, approvalId));
    const offer = row ? await offerOf(db, userId, row) : null;
    const text = offer && written(locale, offer);
    return text ? { text, hash: createHash("sha256").update(JSON.stringify(offer)).digest("hex") } : null;
  } catch {
    return null;
  }
}
