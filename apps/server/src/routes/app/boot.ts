import { getMembership } from "@agenteschat/engine";
import { createRoute, z } from "@hono/zod-openapi";
import { apiError } from "../../http/errors";
import { type AppDeps, createAppRouter, errors, json, OrgParams, requireSession, security } from "./context";

const tags = ["Organizations"];

/**
 * What a workspace's first screen reads, each by the route that answers it alone (ADR 0268): the name an app asks
 * for, and the path under `/organizations/{orgId}`. The same answer, byte for byte, as asking that route.
 */
export const BOOT_PARTS = {
  channels: "/channels",
  dms: "/dms",
  agents: "/agents",
  formerAgents: "/former-agents",
  members: "/members",
  roles: "/roles",
  agentStatus: "/agent-status",
  working: "/active-runs",
  approvals: "/approvals",
  notificationCount: "/notifications/count",
  unreadThreads: "/unread-threads",
  machineOutages: "/machines/outages",
  sidebarView: "/me/sidebar/view",
} as const;

export type BootPart = keyof typeof BOOT_PARTS;
const PART_NAMES = Object.keys(BOOT_PARTS) as BootPart[];

/** The request's headers a part's request carries: the session and the app's own, never a body's or an encoding. */
const DROPPED_HEADERS = ["accept-encoding", "content-length", "content-type", "transfer-encoding", "connection"];

/**
 * `GET …/boot` (ADR 0268): a workspace's first screen in one round trip. Each part is read in-process through the
 * route that answers it alone (`ask`: the whole app, its middlewares included), so its answer, its checks and its
 * errors are that route's; they run side by side, the session read once and kept (`sessionOf`). A part that fails
 * says its status and the app reads it on its own. The routes stay as they are: they are what refreshes each part.
 */
export function bootRoutes(deps: AppDeps, ask: (request: Request) => Promise<Response>) {
  const app = createAppRouter(deps);
  app.use("/organizations/:orgId/boot", requireSession(deps.auth));
  app.openapi(
    createRoute({
      method: "get",
      path: "/organizations/{orgId}/boot",
      tags,
      security,
      summary: "A workspace's first screen in one read",
      description: `Each part is exactly what its own route answers (status and body), read in one request (ADR 0268): ${PART_NAMES.map(
        (p) => `\`${p}\` (\`GET …${BOOT_PARTS[p]}\`)`,
      ).join(
        ", ",
      )}. \`parts\` names the ones wanted (default: all; unknown names are left out). A part that failed has its status and its error; read it from its route.`,
      request: {
        params: OrgParams,
        query: z.object({
          parts: z
            .string()
            .max(400)
            .optional()
            .openapi({ description: "Comma-separated part names; all when absent.", example: "channels,dms,agents" }),
        }),
      },
      responses: {
        200: json(
          z
            .object({
              parts: z.record(
                z.string(),
                z.object({
                  status: z.number().int().openapi({ description: "What its own route answered." }),
                  body: z.unknown().openapi({ description: "Its own route's JSON body; null when it had none." }),
                }),
              ),
            })
            .openapi("WorkspaceBoot"),
        ),
        ...errors,
      },
    }),
    async (c) => {
      const { orgId } = c.req.valid("param");
      // One refusal for who isn't in the workspace, rather than one per part.
      if (!(await getMembership(deps.db, c.get("user").id, orgId)))
        return apiError(c, 404, "not_found", "Organization not found");
      const asked = c.req
        .valid("query")
        .parts?.split(",")
        .map((p) => p.trim());
      const wanted = asked ? PART_NAMES.filter((p) => asked.includes(p)) : PART_NAMES;
      const headers = new Headers(c.req.raw.headers);
      for (const name of DROPPED_HEADERS) headers.delete(name);
      const base = new URL(c.req.url);
      const read = async (part: BootPart) => {
        const url = new URL(`/api/app/organizations/${encodeURIComponent(orgId)}${BOOT_PARTS[part]}`, base);
        try {
          const res = await ask(new Request(url.href, { method: "GET", headers }));
          const type = res.headers.get("content-type") ?? "";
          if (!type.includes("json")) {
            await res.body?.cancel();
            return [part, { status: res.status, body: null }] as const;
          }
          const body: unknown = await res.json();
          return [part, { status: res.status, body }] as const;
        } catch (error) {
          deps.log?.warn("boot part failed", { part, error });
          return [part, { status: 500, body: null }] as const;
        }
      };
      const parts = Object.fromEntries(await Promise.all(wanted.map(read)));
      return c.json({ parts }, 200);
    },
  );
  return app;
}
