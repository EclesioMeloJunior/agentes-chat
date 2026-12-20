import {
  type CodingDeps,
  channelCodingTasks,
  codingProjects,
  codingSettings,
  controlCodingTask,
  getCodingTask,
  setCodingDestination,
} from "@agenteschat/engine";
import { codingAppIds } from "@agenteschat/providers/coding";
import { createRoute, z } from "@hono/zod-openapi";
import { githubAccess } from "../github-app";
import {
  type AppDeps,
  createAppRouter,
  errors,
  json,
  OrgParams,
  requireSession,
  routineConnectorDeps,
  security,
} from "./context";

const tags = ["Code"];
const agent = OrgParams.extend({ agentId: z.uuid() });
const task = OrgParams.extend({ id: z.uuid() });
const channel = OrgParams.extend({ channelId: z.uuid() });
const appName = z.enum(codingAppIds);
const choose = z.object({ provider: appName, connectionId: z.uuid().nullish() });
const settings = choose.extend({
  provider: appName.nullable(),
  projectId: z.string().trim().min(1).max(512).nullish(),
});
const result = settings.extend({
  hasComputer: z.boolean(),
  defaultComputerId: z.uuid().nullable(),
  computers: z.array(z.object({ id: z.uuid(), label: z.string() })),
  connections: z.array(z.object({ id: z.uuid(), label: z.string(), providers: z.array(appName).optional() })),
});
const card = z
  .object({
    id: z.uuid(),
    threadId: z.uuid().nullable(),
    provider: appName,
    title: z.string(),
    project: z.string(),
    branch: z.string().nullable(),
    changes: z
      .object({ additions: z.number().int().nonnegative(), deletions: z.number().int().nonnegative() })
      .nullable(),
    targetLabel: z.string().nullable(),
    state: z.enum(["starting", "working", "waiting", "completed", "failed", "stopped", "disconnected"]),
    waitingFor: z.enum(["answer", "approval", "app"]).nullable(),
    text: z.string().nullable(),
    url: z.string().nullable(),
    prUrl: z.string().nullable(),
    prState: z.enum(["open", "merged", "closed"]).nullable(),
    ci: z.enum(["pending", "passed", "failed"]).nullable(),
    canControl: z.boolean(),
    updatedAt: z.iso.datetime(),
  })
  .openapi("CodingTask");
const reference = card
  .pick({
    id: true,
    threadId: true,
    title: true,
    state: true,
    waitingFor: true,
    project: true,
    provider: true,
    prState: true,
    ci: true,
    updatedAt: true,
  })
  .extend({ agentId: z.uuid(), threadState: z.enum(["open", "closed", "archived"]).nullable() });
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), prompt: z.string().trim().min(1).max(16_000) }).strict(),
  z.object({ action: z.literal("stop") }).strict(),
  z.object({ action: z.literal("refresh") }).strict(),
]);
const path = "/organizations/{orgId}/agents/{agentId}/coding";
const taskPath = "/organizations/{orgId}/coding-tasks/{id}";

export function codingRoutes(deps: AppDeps) {
  const app = createAppRouter(deps);
  app.use("/organizations/*", requireSession(deps.auth));
  const github = githubAccess(deps);
  const services: CodingDeps = {
    db: deps.db,
    pubsub: deps.adapters.pubsub,
    connectors: routineConnectorDeps(deps),
    hub: deps.extras?.sandbox?.machines?.hub,
    github: { app: () => github.app, http: github.http },
  };
  app.openapi(
    createRoute({
      method: "get",
      path,
      tags,
      security,
      summary: "The agent's coding app and available team connections",
      request: { params: agent },
      responses: { 200: json(result), ...errors },
    }),
    async (c) => {
      const { orgId, agentId } = c.req.valid("param");
      return c.json(await codingSettings(deps.db, c.get("user").id, orgId, agentId), 200);
    },
  );
  app.openapi(
    createRoute({
      method: "put",
      path,
      tags,
      security,
      summary: "Set or clear the agent's preferred app and project for new coding tasks",
      request: { params: agent, body: { required: true, ...json(settings.strict()) } },
      responses: { 200: json(result), ...errors },
    }),
    async (c) => {
      const { orgId, agentId } = c.req.valid("param");
      return c.json(await setCodingDestination(services, c.get("user").id, orgId, agentId, c.req.valid("json")), 200);
    },
  );
  app.openapi(
    createRoute({
      method: "post",
      path: `${path}/projects`,
      tags,
      security,
      summary: "Projects this agent can reach in a coding app",
      request: { params: agent, body: { required: true, ...json(choose.strict()) } },
      responses: {
        200: json(z.object({ projects: z.array(z.object({ id: z.string(), name: z.string() })) })),
        ...errors,
      },
    }),
    async (c) => {
      const { orgId, agentId } = c.req.valid("param");
      return c.json(await codingProjects(services, c.get("user").id, orgId, agentId, c.req.valid("json")), 200);
    },
  );
  app.openapi(
    createRoute({
      method: "get",
      path: "/organizations/{orgId}/channels/{channelId}/coding-tasks",
      tags,
      security,
      summary: "Active and recent coding tasks in a channel",
      request: { params: channel },
      responses: { 200: json(z.object({ tasks: z.array(reference) })), ...errors },
    }),
    async (c) => {
      const { orgId, channelId } = c.req.valid("param");
      return c.json(await channelCodingTasks(deps.db, c.get("user").id, orgId, channelId), 200);
    },
  );
  app.openapi(
    createRoute({
      method: "get",
      path: taskPath,
      tags,
      security,
      summary: "Read a coding task in a conversation I can see",
      request: { params: task },
      responses: { 200: json(card), ...errors },
    }),
    async (c) => {
      const { orgId, id } = c.req.valid("param");
      return c.json(await getCodingTask(services, c.get("user").id, orgId, id), 200);
    },
  );
  app.openapi(
    createRoute({
      method: "post",
      path: taskPath,
      tags,
      security,
      summary: "Answer, refresh or stop a connected coding task",
      request: { params: task, body: { required: true, ...json(action) } },
      responses: { 200: json(card), ...errors },
    }),
    async (c) => {
      const { orgId, id } = c.req.valid("param");
      return c.json(await controlCodingTask(services, c.get("user").id, orgId, id, c.req.valid("json")), 200);
    },
  );
  return app;
}
