import { type ApiClient, createRequester } from "@agenteschat/client";
import { authedFetch } from "@/lib/auth";
import { serverUrl } from "@/lib/server";
import { phoneCallsShape } from "./logic";
import { type CallsApi, callsOver } from "./routes";

export type { CallsApi } from "./routes";

/**
 * The phone's calls, its own requests: the shared client's `calls` names them otherwise (`inviteAgent`,
 * `voicePreviewUrl`) and has no `setAgentVoice`, so taking it made Invite and the voice samples throw. A picture
 * world's fake client with the phone's own names still stands in. `api` is the server's client: a new one (another
 * server) makes new requests.
 */
export function callsApiOf(api: ApiClient): CallsApi {
  const shared: unknown = (api as { calls?: unknown }).calls;
  if (phoneCallsShape(shared)) return shared as CallsApi;
  const base = serverUrl();
  return callsOver(createRequester({ baseUrl: base, fetch: (url, init) => authedFetch(url, init) }), base);
}
