import { othersWroteLast } from "@agenteschat/client/lib/unread";

/** "Seção" of a channel (ADR 0260): pick which of the person's own sections it sits in. */
export const sectorHref = (channelId: string) => `/channel-sector?channelId=${encodeURIComponent(channelId)}` as const;

/**
 * A conversation's long press, as the web's right click: "read" (Marcar como lida) while it has unread messages,
 * "unread" (Marcar como não lida) once read when its newest message is someone else's, never on a muted channel.
 * `last`: the server's own line (a DM's says `mine`), not the row's, which keeps no author for a person's words.
 */
export function readAction(
  unread: number,
  last: Parameters<typeof othersWroteLast>[0],
  meId: string | null | undefined,
  muted = false,
): "read" | "unread" | null {
  if (unread > 0) return "read";
  return !muted && meId && othersWroteLast(last, meId) ? "unread" : null;
}
