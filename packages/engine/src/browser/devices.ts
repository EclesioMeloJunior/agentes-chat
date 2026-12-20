import type { PubSub } from "@agenteschat/adapters";
import { DEVICE_LIMITS, type PairedBrowser } from "@agenteschat/adapters/browser-device";
import {
  and,
  type Database,
  type Executor,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  notInArray,
  schema,
  sql,
} from "@agenteschat/db";
import { canTalkTo, REACH_COLUMNS, speakerOf } from "../audience";
import { recordAudit } from "../audit";
import { randomToken, sha256 } from "../crypto";
import { noDmRefusal } from "../dms";
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from "../errors";
import { publishUserEvent } from "../events";
import { can, type Membership, requireChangePermission, requirePermission } from "../organizations";
import { toolAllowScope, toolDenyScope } from "../tools/scopes";
import { BROWSER_SCOPE, PERSONAL_BROWSER } from "./types";

const { browserDevices: devices, browserDeviceGrants: grants, browserDeviceCalls: calls, agents, agentScopes } = schema;
export type BrowserDeviceRow = typeof devices.$inferSelect;
export const BROWSER_STALE_MS = 55_000;
const PAIR_MS = 5 * 60_000;

export interface BrowserDeviceDeps {
  db: Database;
  pubsub: PubSub;
}

export interface BrowserDeviceView {
  id: string;
  name: string;
  agentIds: string[];
  paused: boolean;
  online: boolean;
  lastSeenAt: string | null;
}

export function browserDeviceView(device: BrowserDeviceRow, agentIds: string[], now = Date.now()): BrowserDeviceView {
  const { id, name, lastSeenAt, paused } = device;
  return {
    id,
    name,
    agentIds,
    paused,
    online: !!lastSeenAt && lastSeenAt.getTime() > now - BROWSER_STALE_MS,
    lastSeenAt: lastSeenAt?.toISOString() ?? null,
  };
}

const owner = (orgId: string, userId: string) =>
  and(eq(devices.orgId, orgId), eq(devices.ownerUserId, userId), isNull(devices.pairExpiresAt));

export const browserDeviceTopic = (id: string) => `browser-device:${id}`;

export async function notifyBrowser(
  deps: BrowserDeviceDeps,
  device: Pick<BrowserDeviceRow, "id" | "orgId" | "ownerUserId">,
) {
  await Promise.all([
    deps.pubsub.publish(browserDeviceTopic(device.id), { type: "changed" }),
    publishUserEvent(deps.pubsub, device.orgId, device.ownerUserId, { type: "devices.changed", orgId: device.orgId }),
  ]).catch(() => {});
}

/** An agent's tombstone keeps its id. Delete its grants to cancel pending calls and return the browsers to wake after commit. */
export async function revokeAgentBrowsers(db: Executor, orgId: string, agentId: string) {
  const removed = await db
    .delete(grants)
    .where(and(eq(grants.orgId, orgId), eq(grants.agentId, agentId)))
    .returning({ id: grants.deviceId });
  const ids = removed.map((d) => d.id);
  if (!ids.length) return [];
  return db
    .select({ id: devices.id, orgId: devices.orgId, ownerUserId: devices.ownerUserId })
    .from(devices)
    .where(and(eq(devices.orgId, orgId), inArray(devices.id, ids)));
}

/** Only agents the person can talk to and that have browser access. A device grant never adds a tool scope. */
async function eligible(db: Executor, membership: Membership, userId: string, deviceId?: string) {
  if (!can(membership, "post")) return [];
  const { orgId } = membership;
  const scoped = and(
    eq(agentScopes.orgId, orgId),
    eq(agentScopes.agentId, agents.id),
    isNull(agentScopes.connectionId),
  );
  const rows = await db
    .select({
      id: agents.id,
      name: agents.name,
      appearance: agents.appearance,
      builtin: agents.builtin,
      ...REACH_COLUMNS,
    })
    .from(agents)
    .where(
      and(
        eq(agents.orgId, orgId),
        isNull(agents.archivedAt),
        isNull(agents.deletedAt),
        sql`exists (select 1 from ${agentScopes} where ${scoped} and ${inArray(agentScopes.scope, [BROWSER_SCOPE, toolAllowScope(PERSONAL_BROWSER)])})`,
        sql`not exists (select 1 from ${agentScopes} where ${scoped} and ${eq(agentScopes.scope, toolDenyScope(PERSONAL_BROWSER))})`,
        deviceId
          ? sql`exists (select 1 from ${grants} where ${grants.orgId} = ${orgId} and ${grants.deviceId} = ${deviceId} and ${grants.agentId} = ${agents.id})`
          : undefined,
      ),
    )
    .orderBy(agents.name);
  return rows
    .filter((a) => canTalkTo(a, userId, speakerOf(membership)) && !noDmRefusal(membership, a))
    .map(({ id, name, appearance }) => ({ id, name, ...(appearance ? { appearance } : {}) }));
}

/** Unlike computers, even the list of profiles is private to its owner. */
export async function listPersonalBrowsers(db: Database, orgId: string, userId: string) {
  const member = await requirePermission(db, userId, orgId, "read");
  const rows = await db
    .select({ device: devices, agentId: grants.agentId })
    .from(devices)
    .leftJoin(grants, and(eq(grants.orgId, orgId), eq(grants.deviceId, devices.id)))
    .where(owner(orgId, userId))
    .orderBy(devices.createdAt, grants.agentId);
  const seen = new Map<string, BrowserDeviceView>();
  for (const { device, agentId } of rows) {
    const view = seen.get(device.id) ?? browserDeviceView(device, []);
    if (agentId) view.agentIds.push(agentId);
    seen.set(device.id, view);
  }
  return {
    browsers: [...seen.values()],
    browserAgents: rows.length && can(member, "pair_computers") ? await eligible(db, member, userId) : [],
  };
}

export async function createBrowserPairing(db: Database, orgId: string, userId: string) {
  await requireChangePermission(db, userId, orgId, "pair_computers");
  const code = `acbp_${randomToken()}`;
  const expiresAt = new Date(Date.now() + PAIR_MS);
  const id = await db.transaction(async (tx) => {
    const members = schema.organizationMembers;
    await tx
      .select({ id: members.userId })
      .from(members)
      .where(and(eq(members.orgId, orgId), eq(members.userId, userId)))
      .for("update");
    // A replacement code invalidates a previous one, without changing any paired profile.
    await tx
      .delete(devices)
      .where(and(eq(devices.orgId, orgId), eq(devices.ownerUserId, userId), isNotNull(devices.pairExpiresAt)));
    const [created] = await tx
      .insert(devices)
      .values({ orgId, ownerUserId: userId, pairExpiresAt: expiresAt, tokenHash: sha256(code) })
      .returning({ id: devices.id });
    if (!created) throw new Error("Could not create browser pairing");
    return created.id;
  });
  return { id, code, expiresAt: expiresAt.toISOString() };
}

function browserName(name: string) {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean || clean.length > DEVICE_LIMITS.name) throw new ValidationError("Give this browser a name");
  return clean;
}

function audit(db: Executor, device: BrowserDeviceRow, action: string, details?: Record<string, unknown>) {
  return recordAudit(db, {
    orgId: device.orgId,
    actor: { type: "person", id: device.ownerUserId },
    action: `browser_device.${action}`,
    target: { type: "browser_device", id: device.id },
    details,
  });
}

export async function pairBrowser(deps: BrowserDeviceDeps, code: string, name: string) {
  const token = `acbd_${randomToken(32)}`;
  const result = await deps.db.transaction(async (tx) => {
    const [device] = await tx
      .update(devices)
      .set({
        name: browserName(name),
        tokenHash: sha256(token),
        pairExpiresAt: null,
        lastSeenAt: new Date(),
      })
      .where(and(eq(devices.tokenHash, sha256(code)), gt(devices.pairExpiresAt, new Date())))
      .returning();
    if (!device) throw new UnauthorizedError("The pairing code is invalid or expired");
    const member = await requireChangePermission(tx, device.ownerUserId, device.orgId, "pair_computers");
    await audit(tx, device, "paired");
    return { device, workspace: member.orgName };
  });
  await notifyBrowser(deps, result.device);
  return {
    token,
    browser: {
      id: result.device.id,
      name: result.device.name,
      workspace: result.workspace,
      orgId: result.device.orgId,
      agents: [],
    } satisfies PairedBrowser,
  };
}

export async function authenticateBrowser(db: Database, token: string): Promise<BrowserDeviceRow> {
  if (!/^acbd_[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedError();
  const [device] = await db
    .select()
    .from(devices)
    .where(and(eq(devices.tokenHash, sha256(token)), isNull(devices.pairExpiresAt)));
  if (!device) throw new UnauthorizedError();
  await requireChangePermission(db, device.ownerUserId, device.orgId, "pair_computers");
  return device;
}

export async function pairedBrowser(db: Database, device: BrowserDeviceRow): Promise<PairedBrowser> {
  const { orgId, ownerUserId, id, name } = device;
  const member = await requireChangePermission(db, ownerUserId, orgId, "pair_computers");
  return { id, name, orgId, workspace: member.orgName, agents: await eligible(db, member, ownerUserId, id) };
}

export async function updatePersonalBrowser(
  deps: BrowserDeviceDeps,
  orgId: string,
  userId: string,
  id: string,
  patch: { name?: string; agentIds?: string[] },
) {
  const member = await requireChangePermission(deps.db, userId, orgId, "pair_computers");
  const device = await deps.db.transaction(async (tx) => {
    const [device] = await tx
      .select()
      .from(devices)
      .where(and(owner(orgId, userId), eq(devices.id, id)))
      .for("update");
    if (!device) throw new NotFoundError();
    if (patch.name !== undefined) {
      device.name = browserName(patch.name);
      await tx
        .update(devices)
        .set({ name: device.name })
        .where(and(eq(devices.orgId, orgId), eq(devices.id, id)));
    }
    if (patch.agentIds) {
      const ids = [...new Set(patch.agentIds)];
      const allowed = new Set((await eligible(tx, member, userId)).map((a) => a.id));
      if (ids.some((agentId) => !allowed.has(agentId))) throw new ForbiddenError();
      // Removing a grant also cancels its pending command. A rename must not interrupt a task.
      await tx
        .delete(grants)
        .where(
          and(
            eq(grants.orgId, orgId),
            eq(grants.deviceId, id),
            ids.length ? notInArray(grants.agentId, ids) : undefined,
          ),
        );
      if (ids.length)
        await tx
          .insert(grants)
          .values(ids.map((agentId) => ({ orgId, deviceId: id, agentId })))
          .onConflictDoNothing();
    }
    await audit(tx, device, "updated", patch.agentIds ? { agentIds: patch.agentIds } : undefined);
    return device;
  });
  await notifyBrowser(deps, device);
}

export async function removePersonalBrowser(deps: BrowserDeviceDeps, orgId: string, userId: string, id: string) {
  await requirePermission(deps.db, userId, orgId, "read");
  const device = await deps.db.transaction(async (tx) => {
    const [device] = await tx
      .delete(devices)
      .where(and(owner(orgId, userId), eq(devices.id, id)))
      .returning();
    if (!device) throw new NotFoundError();
    await audit(tx, device, "removed");
    return device;
  });
  await notifyBrowser(deps, device);
}

export async function pausePersonalBrowser(deps: BrowserDeviceDeps, device: BrowserDeviceRow, paused: boolean) {
  const { id, orgId } = device;
  await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .update(devices)
      .set({ paused })
      .where(and(eq(devices.orgId, orgId), eq(devices.id, id)))
      .returning();
    if (!row) throw new UnauthorizedError();
    if (paused) await tx.delete(calls).where(and(eq(calls.orgId, orgId), eq(calls.deviceId, id)));
    await audit(tx, row, paused ? "paused" : "resumed");
  });
  await notifyBrowser(deps, device);
}

export async function sweepBrowserDevices(db: Database, now = new Date()) {
  await db.delete(calls).where(lt(calls.expiresAt, now));
  await db.delete(devices).where(lt(devices.pairExpiresAt, now));
}
