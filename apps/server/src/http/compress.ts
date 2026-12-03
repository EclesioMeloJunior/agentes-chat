import { createMiddleware } from "hono/factory";

/**
 * Below this a JSON answer goes as it is: gzip's header and the work cost more than the bytes they save.
 */
export const COMPRESS_MIN_BYTES = 1024;
/** Up to this, gzipped at once (well under a millisecond); above it, on a stream, so a large list never holds the loop. */
const COMPRESS_SYNC_MAX_BYTES = 256 * 1024;
/** zlib's level 5: most of level 9's savings on JSON, at a fraction of its time. */
const GZIP_LEVEL = 5;

const NO_TRANSFORM = /(?:^|,)\s*no-transform\s*(?:,|$)/i;
const VARY_ACCEPT_ENCODING = /(?:^|,)\s*accept-encoding\s*(?:,|$)/i;

/** Whether the request takes gzip: listed with a weight above 0, or a `*` that is. */
export function acceptsGzip(header: string | undefined): boolean {
  if (!header) return false;
  let wildcard: number | null = null;
  for (const part of header.split(",")) {
    const [name = "", ...params] = part.trim().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const weight = q ? Number(q.slice(2)) : 1;
    const coding = name.trim().toLowerCase();
    if (coding === "gzip" || coding === "x-gzip") return weight > 0;
    if (coding === "*") wildcard = weight;
  }
  return wildcard !== null && wildcard > 0;
}

/**
 * The app's JSON answers gzipped for a client that takes it (every browser, the phone's networking, Bun's fetch). The
 * lists the apps read on start and on every return (messages with their cards, channels, agents) are text that
 * shrinks to a fifth, and a server with nothing in front of it sent them whole: static files were already compressed
 * at build time, the API never was. Only JSON: streams (server-sent events, downloads, a socket's upgrade) and what
 * is already encoded pass as they are, and so does an answer marked `no-transform`.
 */
export const compressJson = createMiddleware(async (c, next) => {
  await next();
  const res = c.res;
  if (c.req.method === "HEAD" || res.status === 101 || res.status === 204 || res.status === 206 || res.status === 304)
    return;
  if (!res.body || res.headers.has("content-encoding") || res.headers.has("transfer-encoding")) return;
  const type = res.headers.get("content-type") ?? "";
  if (!/^application\/(?:[\w.+-]+\+)?json\b/i.test(type)) return;
  const cacheControl = res.headers.get("cache-control");
  if (cacheControl && NO_TRANSFORM.test(cacheControl)) return;
  // The answer depends on the request's header from here on, compressed or not: a cache in front keeps both.
  const vary = res.headers.get("vary");
  const varies = vary === "*" || (vary !== null && VARY_ACCEPT_ENCODING.test(vary));
  const withVary = varies ? null : vary ? `${vary}, Accept-Encoding` : "Accept-Encoding";
  if (!acceptsGzip(c.req.header("accept-encoding"))) {
    if (withVary) c.res.headers.set("vary", withVary);
    return;
  }
  const declared = Number(res.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared < COMPRESS_MIN_BYTES) {
    if (withVary) c.res.headers.set("vary", withVary);
    return;
  }
  // A JSON answer is already whole in memory (`c.json`): read, it tells its size without guessing.
  const bytes = new Uint8Array(await res.arrayBuffer());
  const headers = new Headers(res.headers);
  if (withVary) headers.set("vary", withVary);
  if (bytes.byteLength < COMPRESS_MIN_BYTES) {
    c.res = undefined;
    c.res = new Response(bytes, { status: res.status, statusText: res.statusText, headers });
    return;
  }
  headers.set("content-encoding", "gzip");
  const etag = headers.get("etag");
  if (etag && !etag.startsWith("W/")) headers.set("etag", `W/${etag}`);
  let body: Uint8Array | ReadableStream<Uint8Array>;
  if (bytes.byteLength <= COMPRESS_SYNC_MAX_BYTES) {
    body = Bun.gzipSync(bytes, { level: GZIP_LEVEL });
    headers.set("content-length", String(body.byteLength));
  } else {
    body = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    headers.delete("content-length");
  }
  // Unset first: Hono's setter would copy the old answer's headers (its length among them) over these.
  c.res = undefined;
  c.res = new Response(body, { status: res.status, statusText: res.statusText, headers });
});
