/**
 * Product analytics (ADR 0274), sent by this server alone to its collector (`ANALYTICS_API_URL`), apart from the
 * installation's usage report (`TELEMETRY`). Two ways in: the apps' tracker calls (`@agenteschat/analytics`), which
 * reach this server at `POST /api/app/t/<call>` and go on at once to `<url>/t/<call>` (`forward`), and what happens
 * inside the workspaces, from the `product_analytics.track` outbox job to `<url>` as a JSON batch of calls in the
 * Segment spec's shape (`send`).
 */

/** Fields every call carries: its own id (the same on a retry, so a collector can drop a repeat) and when it was. */
interface AnalyticsCallBase {
  messageId: string;
  /** The account's id. */
  userId: string;
  /** ISO 8601. */
  timestamp: string;
  context: {
    /** The person's e-mail and language, as `identify` says them: a collector that keeps no state finds them here. */
    traits: AnalyticsTraits;
    library: { name: string };
  };
}

/** Who the person is: their e-mail (a collector can match their payments by it) and language, never a name. */
export interface AnalyticsTraits {
  email: string;
  language?: string;
}

export interface AnalyticsIdentify extends AnalyticsCallBase {
  type: "identify";
  traits: AnalyticsTraits;
}

/** Something they did: its name, and ids, counts and choices only. */
export interface AnalyticsTrack extends AnalyticsCallBase {
  type: "track";
  event: string;
  properties: Record<string, string | number | boolean>;
}

/** Their account is gone: the collector deletes the person (by `userId`, else `context.traits.email`) and their data. */
export interface AnalyticsDelete extends AnalyticsCallBase {
  type: "delete";
}

export type AnalyticsCall = AnalyticsIdentify | AnalyticsTrack | AnalyticsDelete;

/**
 * Where a tracker call came from: the visitor's address as this server read it (null when it couldn't), and their
 * app's user agent.
 */
export interface TrackerOrigin {
  ip: string | null;
  userAgent: string | null;
}

/** The collector's answer to a tracker call: its status, and its JSON when it sent some (`i` reads it). */
export interface TrackerAnswer {
  status: number;
  body: unknown;
}

export interface ProductAnalyticsSender {
  /**
   * `sent`, or `refused` when the collector said no for good (a bad key, a malformed batch): the job drops it. Throws
   * when it couldn't answer, so the job tries again.
   */
  send(batch: AnalyticsCall[]): Promise<"sent" | "refused">;
  /**
   * One tracker call (`e`, `ce`, `i`, `b`, `h`), already checked, to `<url>/t/<call>` at once, with the visitor's
   * address (`x-visitor-ip`) and user agent (`x-visitor-user-agent`): a collector places the visit and the device
   * by them. Throws when the collector couldn't be reached in time.
   */
  forward(call: string, body: unknown, from: TrackerOrigin): Promise<TrackerAnswer>;
}

/** The collector as the config resolved it (`productAnalyticsOf`). */
export interface ProductAnalyticsSenderConfig {
  url: string;
  key: string | null;
}

/** The name calls carry in `context.library`. */
export const ANALYTICS_LIBRARY = "agentes.chat-server";

const TIMEOUT_MS = 10_000;
/** A tracker call is forwarded while the app waits (only `i` reads the answer): never long. */
const FORWARD_TIMEOUT_MS = 5_000;
/** The collector's answer to a tracker call, read at most this far (an id and a flag). */
const ANSWER_MAX_BYTES = 4096;

/** The collector's answer: a 4xx other than 408 and 429 won't change on a retry; anything else not 2xx might. */
async function answer(res: Response): Promise<"sent" | "refused"> {
  await res.body?.cancel().catch(() => undefined);
  if (res.ok) return "sent";
  if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return "refused";
  throw new Error(`product analytics: the collector answered ${res.status}`);
}

/** The sender for the config's collector, or null: none set. */
export function createProductAnalyticsSender(
  config: ProductAnalyticsSenderConfig | null,
  fetchFn: typeof fetch = fetch,
): ProductAnalyticsSender | null {
  if (!config) return null;
  const { url, key } = config;
  const base = withoutTrailingSlashes(url);
  const auth: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
  return {
    send: async (batch) =>
      fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...auth },
        body: JSON.stringify({ batch, sentAt: new Date().toISOString() }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).then(answer),
    forward: async (call, body, from) => {
      const res = await fetchFn(`${base}/t/${call}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...auth,
          // Headers of their own, never `x-forwarded-for`, which every proxy on the way rewrites: the collector takes
          // them from this server alone, which its key names.
          ...(from.ip ? { "x-visitor-ip": from.ip } : {}),
          ...(from.userAgent ? { "x-visitor-user-agent": from.userAgent } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      });
      return { status: res.status, body: await jsonOf(res) };
    },
  };
}

/**
 * `url` without the slashes it ends with, read from the end. Not by `/\/+$/`, which reads each run of slashes that
 * doesn't end the string again from each of its slashes: quadratic in its length.
 */
export function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charAt(end - 1) === "/") end--;
  return url.slice(0, end);
}

/** A small JSON answer, or null: none, too long, or not JSON. */
async function jsonOf(res: Response): Promise<unknown> {
  try {
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) {
      await res.body?.cancel();
      return null;
    }
    const text = await res.text();
    return text.length > ANSWER_MAX_BYTES ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
