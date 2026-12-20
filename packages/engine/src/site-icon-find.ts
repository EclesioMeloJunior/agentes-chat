import {
  absolute,
  getFollowing,
  iconSide,
  LINK_PREVIEW_LIMITS,
  linkTags,
  readCappedBytes,
  readHead,
  tagsOnly,
} from "./link-previews";
import { publicHttpsFetch, type ResolveHost } from "./net-guard";
import { SITE_ICON_SIDE, siteIconPicture } from "./site-icon-picture";

/** Outbound HTTP and DNS (tests inject fakes); absent: `publicHttpsFetch`, whatever the server lets others reach. */
export interface SiteIconNet {
  http?: typeof fetch;
  resolveHost?: ResolveHost;
}

export interface FoundSiteIcon {
  image: Uint8Array;
  /** Where the site keeps it, and what makes the next request for it conditional. */
  url: string;
  etag: string | null;
  lastModified: string | null;
}

/** For one site: its page, then the icon files tried. Nobody waits for it. */
const SITE_TIMEOUT_MS = 12_000;
const ICON_BYTES = 512 * 1024;
const ICON_TRIES = 4;
/** An icon this size or more ends the search; a smaller one is kept only when no better one answers. */
const GOOD_SIDE = 32;

/** The icon files a page's head names, best first: raster ones near the kept side, then home-screen ones. */
export function declaredIcons(html: string, base: URL): string[] {
  const found: { href: string; score: number }[] = [];
  for (const a of linkTags(tagsOnly(html))) {
    const rel = (a.rel ?? "").toLowerCase().split(/\s+/);
    const touch = rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed");
    if (!touch && !rel.includes("icon")) continue;
    const href = a.href?.trim() ? absolute(a.href.trim(), base) : undefined;
    if (!href?.startsWith("https://") || href.length > LINK_PREVIEW_LIMITS.urlMax) continue;
    // An SVG is never read. One for dark tabs is drawn in white, and the apps' tile is white.
    if (/svg/i.test(a.type ?? "") || /\.svg(?:[?#]|$)/i.test(href)) continue;
    if (/prefers-color-scheme\s*:\s*dark/i.test(a.media ?? "")) continue;
    const side = iconSide(a.sizes);
    const score = side >= SITE_ICON_SIDE ? 1000 - side / 10 : side >= 48 ? 800 : touch ? 700 : side || 40;
    found.push({ href, score });
  }
  return found.sort((x, y) => y.score - x.score).map((f) => f.href);
}

/**
 * A site's icon, from the site itself and no one else: the ones its front page names, then its `/favicon.ico`, each
 * through the outbound guard at every hop. Only `domain` (`siteDomain`) and its `www.` are ever asked for, and what
 * they point at. Null when nothing it answers is a picture.
 */
export async function findSiteIcon(domain: string, net: SiteIconNet = {}): Promise<FoundSiteIcon | null> {
  const signal = AbortSignal.timeout(SITE_TIMEOUT_MS);
  const http = httpOf(net);
  const tries: string[] = [];
  const hosts = [domain, `www.${domain}`];
  for (const host of hosts) {
    const page = await getFollowing(`https://${host}/`, "text/html,application/xhtml+xml;q=0.9", http, net, signal);
    if (!page) continue;
    if (/html/i.test(page.res.headers.get("content-type") ?? "")) {
      const head = await readHead(page.res, signal).catch(() => "");
      tries.push(...declaredIcons(head, page.url).slice(0, ICON_TRIES));
    } else await page.res.body?.cancel().catch(() => undefined);
    tries.push(new URL("/favicon.ico", page.url).toString());
    break;
  }
  // A page that refuses a reader often still serves its icon.
  for (const host of hosts) tries.push(`https://${host}/favicon.ico`);
  let best: (FoundSiteIcon & { side: number }) | null = null;
  for (const url of new Set(tries)) {
    if (signal.aborted) break;
    const found = await readIcon(url, net, signal);
    if (!found || found === "same") continue;
    if (!best || found.side > best.side) best = found;
    if (best.side >= GOOD_SIDE) break;
  }
  return best;
}

/** The icon kept before, asked again where it was: `same` when the site says it didn't change. Null: not there. */
export async function recheckSiteIcon(
  kept: { url: string; etag: string | null; lastModified: string | null },
  net: SiteIconNet = {},
): Promise<FoundSiteIcon | "same" | null> {
  return readIcon(kept.url, net, AbortSignal.timeout(SITE_TIMEOUT_MS), {
    ...(kept.etag ? { "if-none-match": kept.etag } : {}),
    ...(kept.lastModified ? { "if-modified-since": kept.lastModified } : {}),
  });
}

/**
 * A well-known site's icon from DuckDuckGo's icon service, for the ones that turn a server's request away. Only for
 * names everyone knows (`KNOWN_SITES`): asking tells the service nothing about the people here.
 */
export async function serviceSiteIcon(domain: string, net: SiteIconNet = {}): Promise<FoundSiteIcon | null> {
  const found = await readIcon(
    `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    net,
    AbortSignal.timeout(SITE_TIMEOUT_MS),
  );
  return found === "same" ? null : found;
}

/** Always the guarded fetch: an icon is never worth reaching the operator's own network. */
const httpOf = (net: SiteIconNet): typeof fetch => net.http ?? publicHttpsFetch();

async function readIcon(
  url: string,
  net: SiteIconNet,
  signal: AbortSignal,
  conditional?: Record<string, string>,
): Promise<(FoundSiteIcon & { side: number }) | "same" | null> {
  const got = await getFollowing(url, "image/png,image/x-icon,image/*;q=0.8", httpOf(net), net, signal, conditional);
  if (!got) return null;
  if (got.res.status === 304) return "same";
  const file = await readCappedBytes(got.res, ICON_BYTES, signal).catch(() => null);
  const picture = file?.byteLength ? await siteIconPicture(file) : null;
  const header = (name: string) => got.res.headers.get(name)?.slice(0, 200) ?? null;
  return picture && { ...picture, url, etag: header("etag"), lastModified: header("last-modified") };
}
