import type { PubSub } from "@agenteschat/adapters";
import { and, type Database, type Executor, eq, inArray, isNull, rowsOf, schema, sql } from "@agenteschat/db";
import { announceCodeSession } from "./code-session-events";
import { machineRule, mayUseDevice, phoneRule, sessionAllows } from "./devices";
import { resolveNotifications } from "./notifications";
import { getMembership } from "./organizations";
import type { ToolContext } from "./tools/types";

/**
 * A code session's phones (ADR 0215 §18): the row-level work on `code_sessions.devices` (which phones the session
 * shows, who added each, the ones a person took out) and on the device consent bound to the session
 * (`device_access_requests.code_session_id`). The person-facing add and remove live in `code-sessions.ts`, which
 * imports this file: this one never imports it, and tells the session's people through `code-session-events.ts`.
 */

const { codeSessions, deviceAccessRequests, machinePhones, machines } = schema;

/** The most phones a session shows at once. */
export const CODE_SESSION_DEVICES_MAX = 4;

/** What changing a session's phones did (`changeSessionDevices`). */
export type SessionDevicesOutcome = "added" | "there" | "full" | "removed" | "closed" | "unchanged";

/** A session's phone as its read gives it, for one reader. */
export interface CodeSessionDeviceView {
  phoneId: string;
  addedBy: schema.CodeSessionDevice["addedBy"];
  at: string;
  /** This reader may watch it here: their own permission, or the session's consent. */
  watch: boolean;
}

/** The phones a session shows: its entries a person didn't take out, in the order they were added. */
export function shownDevices(devices: schema.CodeSessionDevice[] | null | undefined): schema.CodeSessionDevice[] {
  return Array.isArray(devices) ? devices.filter((d) => !d.removed) : [];
}

/**
 * An open session's phones, read fresh (the device tools read them on every call, never from the run's place): the
 * ones it shows, the ones a person took out, and the session's computer. Null for a closed or missing session.
 */
export async function sessionDevicesOf(
  db: Executor,
  orgId: string,
  sessionId: string,
): Promise<{ shown: string[]; removed: string[]; machineId: string | null } | null> {
  const [row] = await db
    .select({ devices: codeSessions.devices, machineId: codeSessions.machineId })
    .from(codeSessions)
    .where(and(eq(codeSessions.orgId, orgId), eq(codeSessions.id, sessionId), isNull(codeSessions.archivedAt)))
    .limit(1);
  if (!row) return null;
  const devices = Array.isArray(row.devices) ? row.devices : [];
  return {
    shown: shownDevices(devices).map((d) => d.phoneId),
    removed: devices.filter((d) => d.removed).map((d) => d.phoneId),
    machineId: row.machineId,
  };
}

/**
 * Adds a phone to an open session, or takes one out, under the row's lock. Only `devices` changes: `updated_at` orders
 * the sessions' list, which a phone doesn't move. Adding: `there` when it already shows; a person's add brings back one
 * taken out, the agent's answers `removed` and leaves it out; `full` when the session already shows
 * `CODE_SESSION_DEVICES_MAX` phones still in the workspace. Taking out: the entry stays, marked `removed`, so the agent
 * doesn't add it back (`unchanged` when it doesn't show). `closed`: the session is closed or gone. The callers tell the
 * session's people.
 */
export async function changeSessionDevices(
  deps: { db: Database; pubsub?: PubSub },
  orgId: string,
  sessionId: string,
  change: { add: string; by: { type: "person" | "agent"; id: string } } | { remove: string; by: string },
): Promise<SessionDevicesOutcome> {
  return deps.db.transaction(async (tx): Promise<SessionDevicesOutcome> => {
    const [row] = await tx
      .select({ devices: codeSessions.devices })
      .from(codeSessions)
      .where(and(eq(codeSessions.orgId, orgId), eq(codeSessions.id, sessionId), isNull(codeSessions.archivedAt)))
      .for("update");
    if (!row) return "closed";
    const devices = Array.isArray(row.devices) ? row.devices : [];
    const at = new Date().toISOString();
    let next: schema.CodeSessionDevice[];
    let outcome: SessionDevicesOutcome;
    if ("remove" in change) {
      const entry = devices.find((d) => d.phoneId === change.remove);
      if (!entry || entry.removed) return "unchanged";
      next = devices.map((d) => (d === entry ? { ...d, removed: { by: change.by, at } } : d));
      outcome = "removed";
    } else {
      const entry = devices.find((d) => d.phoneId === change.add);
      if (entry && !entry.removed) return "there";
      if (entry && change.by.type === "agent") return "removed";
      let kept = devices;
      const shown = shownDevices(devices).map((d) => d.phoneId);
      if (shown.length >= CODE_SESSION_DEVICES_MAX) {
        // Only phones still in the workspace count: one removed from it is left out of every read.
        const live = await tx
          .select({ id: machinePhones.id })
          .from(machinePhones)
          .where(
            and(eq(machinePhones.orgId, orgId), inArray(machinePhones.id, shown), isNull(machinePhones.deletedAt)),
          );
        if (live.length >= CODE_SESSION_DEVICES_MAX) return "full";
        const alive = new Set(live.map((p) => p.id));
        kept = devices.filter((d) => d.removed || alive.has(d.phoneId));
      }
      next = [...kept.filter((d) => d.phoneId !== change.add), { phoneId: change.add, addedBy: change.by, at }];
      outcome = "added";
    }
    await tx
      .update(codeSessions)
      .set({ devices: next })
      .where(and(eq(codeSessions.orgId, orgId), eq(codeSessions.id, sessionId)));
    return outcome;
  });
}

/**
 * A phone the session's own agent just used in its session joins it (the device tools, after a successful use), and
 * the session's people are told. Null outside a session and for an agent called in, which never adds one.
 */
export async function joinCodeSessionDevice(
  deps: { db: Database; pubsub?: PubSub },
  ctx: Pick<ToolContext, "orgId" | "agentId" | "channelId" | "codeSession">,
  phoneId: string,
): Promise<SessionDevicesOutcome | null> {
  const sessionId = ctx.codeSession?.id;
  if (!sessionId) return null;
  const outcome = await changeSessionDevices(deps, ctx.orgId, sessionId, {
    add: phoneId,
    by: { type: "agent", id: ctx.agentId },
  });
  if (outcome === "added")
    await announceCodeSession(deps, { id: sessionId, orgId: ctx.orgId, channelId: ctx.channelId }).catch(
      () => undefined,
    );
  return outcome;
}

/**
 * A session's phones for one of its readers, in the order they were added: the ones it shows that are still in the
 * workspace, with whether the reader may watch each here (`watch`): their own permission (`mayUseDevice`), or the
 * session's consent (`sessionAllows`).
 */
export async function codeSessionDevicesView(
  db: Executor,
  userId: string,
  orgId: string,
  row: { id: string; devices: schema.CodeSessionDevice[] },
): Promise<CodeSessionDeviceView[]> {
  const shown = shownDevices(row.devices);
  if (shown.length === 0) return [];
  const ids = shown.map((d) => d.phoneId);
  const [phones, membership] = await Promise.all([
    db
      .select({
        id: machinePhones.id,
        machineId: machinePhones.machineId,
        ownerUserId: machinePhones.ownerUserId,
        followsHost: machinePhones.followsHost,
        audienceMode: machinePhones.audienceMode,
        audienceUserIds: machinePhones.audienceUserIds,
        audienceRoleIds: machinePhones.audienceRoleIds,
        host: {
          id: machines.id,
          pairedByUserId: machines.pairedByUserId,
          audienceMode: machines.audienceMode,
          audienceUserIds: machines.audienceUserIds,
          audienceRoleIds: machines.audienceRoleIds,
          belongsToWorkspace: machines.belongsToWorkspace,
        },
      })
      .from(machinePhones)
      .leftJoin(machines, and(eq(machines.id, machinePhones.machineId), isNull(machines.deletedAt)))
      .where(and(eq(machinePhones.orgId, orgId), inArray(machinePhones.id, ids), isNull(machinePhones.deletedAt))),
    getMembership(db, userId, orgId),
  ]);
  const byId = new Map(phones.map((p) => [p.id, p]));
  const out: CodeSessionDeviceView[] = [];
  for (const d of shown) {
    const phone = byId.get(d.phoneId);
    if (!phone) continue;
    const rule = phoneRule(phone, phone.host ? machineRule(phone.host) : null);
    const watch =
      membership !== null &&
      ((await mayUseDevice(db, orgId, userId, rule, { membership })) || (await sessionAllows(db, orgId, row.id, rule)));
    out.push({ phoneId: d.phoneId, addedBy: d.addedBy, at: d.at, watch });
  }
  return out;
}

/** How a build reaches a phone, and the order that shows a change on one. */
const SHOW_A_CHANGE =
  "To show a change on a phone: build the app in this worktree with the project's own command, install that build with phone_install (its path as built, relative to this folder), open it with phone_launch, then show it working with phone_flow (record: true) or phone_screenshot. Each recording and screenshot shows in this session with your reply: say what you checked.";

/** "an Android phone", "an Android emulator", "an iPhone", "an iPhone simulator". */
function phoneKindWords(platform: string | null, kind: string | null) {
  if (platform === "ios") return kind === "simulator" ? "an iPhone simulator" : "an iPhone";
  return kind === "emulator" ? "an Android emulator" : "an Android phone";
}

interface BriefRow {
  session_machine_id: string | null;
  name: string | null;
  platform: string | null;
  kind: string | null;
  host_id: string | null;
  host_name: string | null;
}

/**
 * The session's phones for its own agent's turn (a block refreshed every turn): each phone it shows by name, kind and
 * computer, whether a build made in the worktree reaches it, and the order build → install → open → show. Null for
 * another agent and for a closed session. One query, and no online or offline state, so the text changes only when the
 * session's phones do.
 */
export async function codeSessionDevicesBrief(
  db: Executor,
  orgId: string,
  channelId: string,
  agentId: string,
): Promise<string | null> {
  const rows = rowsOf<BriefRow>(
    await db.execute(sql`select cs.machine_id as session_machine_id, p.name, p.platform, p.kind,
        m.id as host_id, m.name as host_name
      from code_sessions cs
      left join lateral (
        select e.entry->>'phoneId' as phone_id, e.n
        from jsonb_array_elements(cs.devices) with ordinality as e(entry, n)
        where e.entry->'removed' is null
      ) d on true
      left join machine_phones p on p.org_id = cs.org_id and p.id::text = d.phone_id and p.deleted_at is null
      left join machines m on m.id = p.machine_id and m.deleted_at is null
      where cs.org_id = ${orgId}::uuid and cs.channel_id = ${channelId}::uuid and cs.agent_id = ${agentId}::uuid
        and cs.archived_at is null
      order by d.n`),
  );
  const [first] = rows;
  if (!first) return null;
  const lines = rows.flatMap((r) => {
    if (r.name === null) return [];
    const where =
      r.host_id !== null && r.host_id === first.session_machine_id
        ? " on this session's computer."
        : `${r.host_name === null ? ", not on" : ` on "${r.host_name}", not`} this session's computer: a build made in this worktree isn't there.`;
    return [`- "${r.name}": ${phoneKindWords(r.platform, r.kind)}${where}`];
  });
  if (lines.length === 0)
    return [
      "# This session's phones",
      "None yet. A phone you use here joins the session, and its screen shows beside the conversation to the people here who may see it.",
      SHOW_A_CHANGE,
    ].join("\n");
  return [
    "# This session's phones",
    "These phones show in this session, beside the conversation, to the people here who may see their screens:",
    ...lines,
    SHOW_A_CHANGE,
    ...(lines.length === 1 ? ["With one phone here, leave `phone` out of the phone tools."] : []),
  ].join("\n");
}

/**
 * The session's consent for a phone ends (its owner took it out of the session): its `Allow for this session` and
 * `Always` rows for the session become `expired`. An `Always` keeps its effect on the phone's rule. Returns how many
 * ended; the callers tell the session's people.
 */
export async function endCodeSessionConsent(
  deps: { db: Executor; pubsub?: PubSub },
  orgId: string,
  sessionId: string,
  phoneId: string,
): Promise<number> {
  const ended = await deps.db
    .update(deviceAccessRequests)
    .set({ status: "expired" })
    .where(
      and(
        eq(deviceAccessRequests.orgId, orgId),
        eq(deviceAccessRequests.codeSessionId, sessionId),
        eq(deviceAccessRequests.phoneId, phoneId),
        inArray(deviceAccessRequests.status, ["once", "always"]),
      ),
    )
    .returning({ id: deviceAccessRequests.id });
  return ended.length;
}

/**
 * A session closed: the requests still waiting for a device's owner in it expire, and their owners' notifications
 * resolve (`device-access:<id>`). Its answered ones end with it (`sessionAllows` reads only open sessions).
 */
export async function expireCodeSessionRequests(
  deps: { db: Database; pubsub?: PubSub },
  orgId: string,
  sessionId: string,
): Promise<number> {
  const expired = await deps.db
    .update(deviceAccessRequests)
    .set({ status: "expired" })
    .where(
      and(
        eq(deviceAccessRequests.orgId, orgId),
        eq(deviceAccessRequests.codeSessionId, sessionId),
        eq(deviceAccessRequests.status, "pending"),
      ),
    )
    .returning({ id: deviceAccessRequests.id });
  for (const r of expired)
    await resolveNotifications(deps, orgId, { groupKey: `device-access:${r.id}` }).catch(() => 0);
  return expired.length;
}
