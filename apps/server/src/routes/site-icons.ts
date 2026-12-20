import { createMemoryRateLimiter, siteDomain } from "@agenteschat/adapters";
import { createSiteIcons } from "@agenteschat/engine";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sessionUser } from "../auth";
import { requestLimitIp } from "../http/client-ip";
import { apiError } from "../http/errors";
import type { AppDeps } from "./app/context";

/**
 * Websites' icons (ADR 0278 §9), the only place the apps load one from: `GET /api/site-icons/<registrable domain>.webp`.
 * The picture is the same for everyone and nothing of anyone's, so browsers, phones and a CDN keep it a day and show it
 * while they ask again. 404 when there is none (kept an hour) or nobody named the site yet (never kept). The extension
 * is one CDNs cache by default.
 */

const A_DAY = "public, max-age=86400, stale-while-revalidate=604800, stale-if-error=604800";
const AN_HOUR = "public, max-age=3600";

/** From one address in a minute, counted in this process (a count in Postgres would cost more than the read). */
const PICTURES_PER_IP = { limit: 1_200, windowMs: 60_000 };

export function registerSiteIcons(api: OpenAPIHono, deps: AppDeps): void {
  const icons =
    deps.extras?.siteIcons ??
    createSiteIcons({ db: deps.db, http: deps.extras?.http, resolveHost: deps.extras?.resolveHost, log: deps.log });
  const pictures = createMemoryRateLimiter();

  api.get("/site-icons/:file{[a-z0-9.-]+\\.webp}", async (c) => {
    const none = (cache: string) => {
      c.header("cache-control", cache);
      return apiError(c, 404, "site_icon.none", "No icon for this site");
    };
    const domain = c.req.param("file").slice(0, -".webp".length);
    if (siteDomain(domain) !== domain) return none(A_DAY);
    const headers = c.req.raw.headers;
    const ip = requestLimitIp(headers, deps.config.TRUSTED_PROXIES);
    if (!(await pictures.consume(ip, PICTURES_PER_IP)).allowed) return apiError(c, 429, "rate_limited", "Slow down");
    const icon = await icons.icon(domain);
    // Only a well-known site is named by a view, and only a signed-in person's view starts one. Any other site's looks
    // never depend on views: a link an agent wrote would otherwise wake a site resting in the table, or keep it asked
    // daily, and so tell the site someone read the link. Those are named by what people do (`SiteIcons.name`).
    if (icons.wellKnown(domain) && (icon !== "unknown" || (await sessionUser(deps.auth, headers)))) {
      void icons.name([domain]);
    }
    if (icon === "none") return none(AN_HOUR);
    if (icon === "unknown") return none("no-store");
    const kept = { etag: icon.etag, "cache-control": A_DAY, "x-content-type-options": "nosniff" };
    // A CDN that compresses on the way weakens the tag.
    const same = headers.get("if-none-match")?.replace(/^W\//, "") === icon.etag;
    if (same) return c.body(null, 304, kept);
    return c.body(icon.image as Uint8Array<ArrayBuffer>, 200, { ...kept, "content-type": "image/webp" });
  });
}
