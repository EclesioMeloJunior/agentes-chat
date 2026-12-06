import { REPORT_OPTIONS } from "./error-scrub";

/**
 * A report's tags: pseudonymous internal ids (org_id, user_id, agent_id, run_id, machine_id), the route as a
 * pattern, the HTTP method and status, a job's kind and attempt. Empty values are left out.
 */
export type ErrorTags = Record<string, string | number | boolean | null | undefined>;

/** Where the server's unexpected errors go besides its log (ADR 0104). */
export interface ErrorReporter {
  /**
   * Reports `error`; `unhandled`: nothing caught it; `eventId`: the id to send it under (`newReportId`). Returns the
   * report's id, or undefined when none is sent.
   */
  capture(error: unknown, tags?: ErrorTags, unhandled?: boolean, eventId?: string): string | undefined;
  /** Waits up to `timeoutMs` for the reports still on their way, before the process exits. */
  flush(timeoutMs: number): Promise<boolean>;
}

/**
 * What an error may carry for its report besides its message: the group it goes in (`fingerprint`, instead of its
 * stack), its level (a slow turn is a `warning`), and contexts of numbers and codes (a turn's timings), which the
 * scrubber keeps where it drops `extra`.
 */
export interface ReportedError extends Error {
  fingerprint?: string[];
  level?: "error" | "warning" | "info";
  contexts?: Record<string, Record<string, unknown>>;
}

export const noErrorReports: ErrorReporter = { capture: () => undefined, flush: async () => true };

/** A report's id (32 hex characters), made before it is sent so an error screen can show it at once. */
export function newReportId(): string {
  const bytes = new Uint8Array(16);
  // `crypto.randomUUID` is missing on a plain-http address and `crypto` itself may be on a phone's engine: an id
  // needs to be unique, not secret.
  if (typeof globalThis.crypto?.getRandomValues === "function") globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The short code an error screen shows for a report, also its `error_id` tag so support can look it up. */
export const shortErrorId = (eventId: string) => eventId.slice(0, 8);

export interface ErrorReportsOptions {
  /** A project's DSN on a Sentry-compatible server (`SENTRY_DSN`); absent: no reports. */
  dsn?: string;
  environment: string;
  release: string;
  fetch?: typeof fetch;
  /** What runs the reporting code: the server's Bun, the phone app's JavaScript engine. */
  platform?: string;
  runtime: { name: string; version?: string };
  /** Contexts every report carries: where it runs (Sentry's `device`, `os`, `app`), never who uses it. */
  contexts?: Record<string, Record<string, unknown>>;
}

/** Reports wait at most this long for the server that takes them. */
const SEND_TIMEOUT_MS = 10_000;

/**
 * Error reports to a Sentry-compatible server, through the Sentry SDK: errors only, scrubbed (`scrubEvent`), each
 * deduplicated and held back while the server rate-limits. Without a DSN nothing is sent and the SDK is never loaded.
 */
export async function createErrorReporter(
  options: ErrorReportsOptions,
  load = () => import("@sentry/core"),
): Promise<ErrorReporter> {
  if (!options.dsn) return noErrorReports;
  const sentry = await load();
  const send = options.fetch ?? fetch;
  const client = new sentry.ServerRuntimeClient({
    ...REPORT_OPTIONS,
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    platform: options.platform ?? "node",
    runtime: options.runtime,
    _metadata: { sdk: { name: "sentry.javascript.core", version: sentry.SDK_VERSION } },
    integrations: [sentry.dedupeIntegration(), sentry.linkedErrorsIntegration()],
    stackParser: sentry.createStackParser(sentry.nodeStackLineParser()),
    transport: (transport) =>
      sentry.createTransport(transport, async ({ body }) => {
        const res = await send(transport.url, {
          method: "POST",
          // A string, or bytes only for an attachment, which these reports never carry.
          body: body as string,
          headers: transport.headers,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        return {
          statusCode: res.status,
          headers: {
            "x-sentry-rate-limits": res.headers.get("x-sentry-rate-limits"),
            "retry-after": res.headers.get("retry-after"),
          },
        };
      }),
  });
  client.init();
  return {
    capture(error, tags = {}, unhandled = false, eventId) {
      const scope = new sentry.Scope();
      scope.setClient(client);
      for (const [name, value] of Object.entries(tags)) {
        if (value !== undefined && value !== null && value !== "") scope.setTag(name, String(value));
      }
      for (const [name, context] of Object.entries(options.contexts ?? {})) scope.setContext(name, context);
      const told = (error ?? {}) as Partial<ReportedError>;
      if (Array.isArray(told.fingerprint)) scope.setFingerprint(told.fingerprint);
      if (told.level) scope.setLevel(told.level);
      for (const [name, context] of Object.entries(told.contexts ?? {})) scope.setContext(name, context);
      return scope.captureException(error, {
        ...(eventId ? { event_id: eventId } : {}),
        data: { mechanism: { type: "generic", handled: !unhandled } },
      });
    },
    flush: async (timeoutMs) => client.flush(timeoutMs),
  };
}

/** For tests: keeps what was reported. */
export function createFakeErrorReporter() {
  const reports: { error: unknown; tags: ErrorTags; unhandled: boolean; eventId?: string }[] = [];
  const reporter: ErrorReporter = {
    capture(error, tags = {}, unhandled = false, eventId) {
      reports.push({ error, tags, unhandled, ...(eventId ? { eventId } : {}) });
      return eventId ?? `report-${reports.length}`;
    },
    flush: async () => true,
  };
  return { ...reporter, reports };
}
