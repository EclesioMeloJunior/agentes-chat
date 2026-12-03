import { WhatsAppError } from "@agenteschat/adapters";
import {
  addWhatsAppAccount,
  connectWhatsAppAccount,
  removeWhatsAppAccount,
  renameWhatsAppAccount,
  WHATSAPP_LABEL_MAX,
  whatsAppStatus,
} from "@agenteschat/engine";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { apiError, errorResponse } from "../../http/errors";
import { type AppDeps, createAppRouter, errors, json, OrgParams, requireSession, security } from "./context";

const tags = ["Connectors"];

const WhatsAppAccount = z
  .object({
    id: z.string().openapi({ description: "The account's id." }),
    label: z.string().openapi({ description: "The name people gave it: what an agent gives as `account`." }),
    state: z.enum(["off", "starting", "qr", "open", "closed"]).openapi({
      description:
        "`off`: no phone linked. `starting`: connecting. `qr`: waiting for the QR to be scanned. `open`: linked and online. `closed`: linked but offline, reconnecting.",
    }),
    qr: z
      .string()
      .nullable()
      .openapi({ description: "While `qr`: the QR to scan with WhatsApp › Linked devices, a PNG data URL." }),
    qrExpiresAt: z.string().nullable().openapi({ description: "When this QR is replaced by the next one." }),
    phone: z.string().nullable().openapi({ description: "The linked phone's number, digits with the country code." }),
    reason: z.string().nullable().openapi({ description: "While `closed`: why, as a short word." }),
  })
  .openapi("WhatsAppAccount");

const WhatsAppView = z
  .object({
    available: z.boolean().openapi({ description: "False when this server has no WhatsApp service (`WHATSAPP_URL`)." }),
    max: z.number().int().openapi({ description: "How many accounts a workspace may link." }),
    accounts: z.array(WhatsAppAccount).openapi({ description: "The workspace's linked phones, oldest first." }),
  })
  .openapi("WhatsApp");

const AccountParams = OrgParams.extend({
  accountId: z.uuid().openapi({ param: { name: "accountId", in: "path" } }),
});
const LabelBody = z.object({
  label: z
    .string()
    .min(1)
    .max(200)
    .openapi({ description: `The account's name, up to ${WHATSAPP_LABEL_MAX} characters, once per workspace.` }),
});
const labelBody = { body: { content: { "application/json": { schema: LabelBody } }, required: true } };

const unavailable = { 502: errorResponse("The WhatsApp service didn't answer (`whatsapp_unavailable`)") };
const tooMany = { 429: errorResponse("Too many tries (`rate_limited`)") };
const nameClash = {
  409: errorResponse(
    "The name is another account's (`whatsapp.label_taken`), or the workspace has as many accounts as it may (`whatsapp.too_many_accounts`)",
  ),
};

/** Limits new QR sessions, each a socket to WhatsApp. */
const CONNECTS = { limit: 10, windowMs: 60_000 };

/**
 * The workspace's WhatsApp accounts (ADR 0274 and its addendum on several accounts), for whoever manages connectors:
 * which phones are linked, the QR to link one, its name and its logout. A QR never leaves these routes but to that
 * person.
 */
export function whatsAppRoutes(deps: AppDeps) {
  const { db, adapters } = deps;
  const app = createAppRouter(deps);
  app.use("/organizations/*", requireSession(deps.auth));

  const serviceDown = (c: Context, error: unknown) => {
    if (error instanceof WhatsAppError)
      return apiError(c, 502, "whatsapp_unavailable", "The WhatsApp service didn't answer. Try again in a moment.");
    throw error;
  };
  const mayStart = async (orgId: string) =>
    (await adapters.rateLimiter.consume(`whatsapp-connect:${orgId}`, CONNECTS)).allowed;

  app.openapi(
    createRoute({
      method: "get",
      path: "/organizations/{orgId}/whatsapp",
      tags,
      security,
      summary: "The workspace's WhatsApp accounts: which phones are linked, or the QR to link one",
      description:
        "Only who may manage connectors. While an account's `state` is `qr` or `starting`, read again every few seconds: the QR is renewed until it is scanned.",
      request: { params: OrgParams },
      responses: { 200: json(WhatsAppView), ...errors, ...unavailable },
    }),
    async (c) => {
      const { orgId } = c.req.valid("param");
      try {
        return c.json(await whatsAppStatus(db, adapters.whatsapp, c.get("user").id, orgId), 200);
      } catch (error) {
        return serviceDown(c, error);
      }
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/organizations/{orgId}/whatsapp/accounts",
      tags,
      security,
      summary: "Add a WhatsApp account and start linking its phone (a QR follows)",
      description:
        "Only who may manage connectors. The workspace's other accounts stay linked. Recorded in the audit log (`whatsapp.connect_started`).",
      request: { params: OrgParams, ...labelBody },
      responses: { 200: json(WhatsAppAccount), ...errors, ...nameClash, ...unavailable, ...tooMany },
    }),
    async (c) => {
      const { orgId } = c.req.valid("param");
      const userId = c.get("user").id;
      if (!(await mayStart(orgId))) return apiError(c, 429, "rate_limited", "Too many tries. Wait a minute.");
      try {
        return c.json(await addWhatsAppAccount(db, adapters.whatsapp, userId, orgId, c.req.valid("json")), 200);
      } catch (error) {
        return serviceDown(c, error);
      }
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/organizations/{orgId}/whatsapp/accounts/{accountId}/connect",
      tags,
      security,
      summary: "Start linking an account's phone again (a QR follows) or reconnect a linked one",
      description: "Only who may manage connectors. Recorded in the audit log (`whatsapp.connect_started`).",
      request: { params: AccountParams },
      responses: { 200: json(WhatsAppAccount), ...errors, ...unavailable, ...tooMany },
    }),
    async (c) => {
      const { orgId, accountId } = c.req.valid("param");
      const userId = c.get("user").id;
      if (!(await mayStart(orgId))) return apiError(c, 429, "rate_limited", "Too many tries. Wait a minute.");
      try {
        return c.json(await connectWhatsAppAccount(db, adapters.whatsapp, userId, orgId, accountId), 200);
      } catch (error) {
        return serviceDown(c, error);
      }
    },
  );

  app.openapi(
    createRoute({
      method: "patch",
      path: "/organizations/{orgId}/whatsapp/accounts/{accountId}",
      tags,
      security,
      summary: "Rename a WhatsApp account",
      description:
        "Only who may manage connectors. The phone stays linked; agents give the new name as `account` from then on. Recorded in the audit log (`whatsapp.renamed`).",
      request: { params: AccountParams, ...labelBody },
      responses: { 200: json(WhatsAppAccount), ...errors, ...nameClash, ...unavailable },
    }),
    async (c) => {
      const { orgId, accountId } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        return c.json(
          await renameWhatsAppAccount(db, adapters.whatsapp, userId, orgId, accountId, c.req.valid("json")),
          200,
        );
      } catch (error) {
        return serviceDown(c, error);
      }
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/organizations/{orgId}/whatsapp/accounts/{accountId}",
      tags,
      security,
      summary: "Unlink one WhatsApp account",
      description:
        "Only who may manage connectors. Logs this server out of that phone's linked devices and forgets the account; the workspace's other accounts stay linked. Recorded in the audit log (`whatsapp.disconnected`).",
      request: { params: AccountParams },
      responses: { 204: { description: "Unlinked" }, ...errors, ...unavailable },
    }),
    async (c) => {
      const { orgId, accountId } = c.req.valid("param");
      try {
        await removeWhatsAppAccount(db, adapters.whatsapp, c.get("user").id, orgId, accountId);
      } catch (error) {
        return serviceDown(c, error);
      }
      return c.body(null, 204);
    },
  );

  return app;
}
