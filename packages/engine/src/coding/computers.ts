import { and, type Database, eq, inArray, isNull, schema, sql } from "@agenteschat/db";
import { deviceComputerColumns } from "../device-resolve";
import { audienceAllows, machineRule } from "../devices";
import { ForbiddenError } from "../errors";
import { mayBeHome } from "../machines";
import { requirePermission } from "../organizations";

const { agents, machines } = schema;

/** A saved app cannot borrow a one-time device grant. Use the same audience on discovery and on every turn. */
async function available(
  db: Database,
  orgId: string,
  userId: string,
  agentId: string,
  machineId?: string,
  knownOrca?: { preferred?: string },
) {
  const rows = await db
    .select({
      ...deviceComputerColumns,
      home: agents.machineId,
      access: machines.access,
      execAllowed: machines.execAllowed,
    })
    .from(machines)
    .innerJoin(agents, and(eq(agents.orgId, machines.orgId), eq(agents.id, agentId), isNull(agents.archivedAt)))
    .where(
      and(
        eq(machines.orgId, orgId),
        machineId === undefined ? undefined : eq(machines.id, machineId),
        isNull(machines.deletedAt),
        isNull(machines.movedToMachineId),
        inArray(machines.os, ["linux", "darwin"]),
        knownOrca
          ? sql`(
          ${machines.id} = ${knownOrca.preferred ?? null}::uuid or nullif(${machines.executors}->'toolchains'->>(case when ${machines.os} = 'linux' then 'orca-ide' else 'orca' end), '') is not null
          or exists (select 1 from ${schema.codingTasks} ct where ct.org_id = ${machines.orgId}
            and ct.agent_id = ${agents.id} and ct.provider = 'orca' and ct.target_id = ${machines.id} and ct.session is not null)
        )`
          : undefined,
      ),
    )
    .orderBy(machines.name, machines.id);
  if (!rows.length) return [];
  const { roleIds } = await requirePermission(db, userId, orgId, "read");
  return rows.filter((m) => {
    if (!(m.access?.tools.commands ?? m.execAllowed)) return false;
    // As for other device tools, the agent can always use its own home. With external
    // provisioning a paired computer is a separate target, even after a change of policy.
    if (m.id === m.home && mayBeHome(m)) return true;
    const rule = machineRule(m);
    return audienceAllows(rule.audience, rule.ownerUserId, { userId, roleIds }, rule.belongsToWorkspace);
  });
}

export async function codingComputers(db: Database, orgId: string, userId: string, agentId: string) {
  const rows = await available(db, orgId, userId, agentId);
  return rows.map(({ id, name }) => ({ id, label: name }));
}

/** Listing tools never runs a command. On Linux `orca` is a screen reader. A
 * compatible host alone is a candidate only if the person explicitly requests Orca. */
export async function orcaComputers(
  db: Database,
  orgId: string,
  userId: string,
  agentId: string,
  requested: boolean,
  preferred?: string,
) {
  const rows = await available(db, orgId, userId, agentId, undefined, requested ? undefined : { preferred });
  return rows.map(({ id, name }) => ({ id, label: name }));
}

export async function requireCodingComputer(
  db: Database,
  orgId: string,
  userId: string,
  agentId: string,
  machineId: string,
) {
  const [computer] = await available(db, orgId, userId, agentId, machineId);
  if (!computer || computer.id !== machineId)
    throw new ForbiddenError("Choose an available computer for the coding app");
}
