import { signPluginToken } from "@agenteschat/engine";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { requestLimitIp } from "../http/client-ip";
import type { AppDeps } from "./app/context";
import { vaultDepsOf } from "./app/vault";

/** Per address: a program renews its token every ~18 minutes; a computer with a few agents asks a handful. */
const TOKENS = { limit: 60, windowMs: 60_000 };

/**
 * `POST /api/plugins/token` (ADR 0280 §4): a plugin's program on an agent's computer asks for a short-lived token
 * with its install's credential (`Authorization: Bearer agp_…`), sent by the `token` script its `configure` step
 * wrote. No session: the credential is the install's own. The answer is the token alone, as text, never cached.
 */
export function registerPluginTokens(api: OpenAPIHono, deps: AppDeps) {
  const vault = vaultDepsOf(deps);
  api.post("/plugins/token", async (c) => {
    c.header("Cache-Control", "no-store");
    const ip = requestLimitIp(c.req.raw.headers, deps.config.TRUSTED_PROXIES);
    const limit = await deps.adapters.rateLimiter.consume(`plugin-token:${ip}`, TOKENS);
    if (!limit.allowed) return c.text("Too many requests: try again in a minute.", 429);
    const given = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    const result = await signPluginToken({ db: deps.db, vault }, given);
    if (!result.ok) return c.text(result.reason, result.status);
    return c.text(result.token, 200);
  });
}
