import { PROVIDERS, type ProviderInfo } from "./catalog";
import { modelProvider } from "./openrouter";
import type { ProviderError } from "./types";

/**
 * The most tools one request lists on an API that speaks Chat Completions for servers we don't know (a workspace's own
 * endpoint, OpenRouter's upstreams): some refuse more ("Too many tools: at most 150 per request"), and a list that
 * long is one no model reads well anyway.
 */
export const COMPATIBLE_MAX_TOOLS = 150;

/** The most tools one request of `model` may list, when its API has a cap; null when none is known. */
export function toolLimitOf(model: string): number | null {
  const provider = modelProvider(model);
  const protocol = provider ? (PROVIDERS as Record<string, ProviderInfo>)[provider]?.protocol : undefined;
  return protocol === "custom" || protocol === "openrouter" ? COMPATIBLE_MAX_TOOLS : null;
}

const TOO_MANY_TOOLS =
  /too many tools|tools?\W.{0,60}(?:at most|maximum|too long|exceed|limit)|(?:at most|maximum of|limit of) \d+ tools/i;
// A number standing alone: not a piece of a model id, a version or a request id.
const LONE_NUMBER = /(?<![\w.-])\d{1,6}(?![\w-])/g;

/**
 * A provider refusing a request for the number of tools it listed (`sent`), before anything streamed: the most it
 * takes when its words name it ("at most 150 per request", "maximum length 128, but got 200"), else null. Null as a
 * whole when the refusal is about something else.
 */
export function toolCountRefusal(
  error: Pick<ProviderError, "status" | "message" | "said" | "partial">,
  sent: number,
): { max: number | null } | null {
  if (error.partial || ![400, 413, 422].includes(error.status ?? 0)) return null;
  // Bounded: a provider's words are no input to scan in quadratic time.
  const words = `${error.said ?? ""} ${error.message}`.slice(0, 2000);
  if (!TOO_MANY_TOOLS.test(words)) return null;
  const numbers = [...words.matchAll(LONE_NUMBER)]
    .map((m) => Number(m[0]))
    .filter((n) => n > 0 && n < sent && n !== error.status);
  return { max: numbers.length > 0 ? Math.max(...numbers) : null };
}
