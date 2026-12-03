/** What a screen an href opens reads first, by the screen. */
export type WarmTarget =
  | { kind: "chat"; channelId: string; threadId: string | null }
  | { kind: "agent"; agentId: string }
  | { kind: "approval"; approvalId: string }
  | { kind: "issue"; number: number };

/** The screens whose first reads `useWarm` knows, from the app's own hrefs (`AppHref`); null for any other. */
export function warmTargetOf(href: string | null | undefined): WarmTarget | null {
  if (!href) return null;
  const [path = "", query = ""] = href.split("?");
  const [, screen, id] = path.split("/");
  if (!id) return null;
  if (screen === "chat") {
    // Read by hand: the app's hrefs carry plain ids, and React Native's `URLSearchParams` lacks parts on older builds.
    const thread = query
      .split("&")
      .find((pair) => pair.startsWith("thread="))
      ?.slice("thread=".length);
    return { kind: "chat", channelId: id, threadId: thread && thread !== id ? thread : null };
  }
  if (screen === "agent") return { kind: "agent", agentId: id };
  if (screen === "approval") return { kind: "approval", approvalId: id };
  if (screen === "issues") {
    const number = Number(id);
    return Number.isInteger(number) && number > 0 ? { kind: "issue", number } : null;
  }
  return null;
}
