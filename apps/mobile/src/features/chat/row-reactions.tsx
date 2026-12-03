import { keys, type ReactionCount, useToggleReaction } from "@agenteschat/client";
import { notifyManager, type QueryClient, useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useOrgId } from "../shared/hooks";

/*
 * A message row's reactions without a query of its own. A conversation mounts a few dozen rows, and each one observed
 * its reactions and the reactions of the message above it (whether that one hangs something under it), and held a
 * reaction mutation (with its own read of who I am): four observers per row, mounted again with every row that
 * scrolls into view. The rows read the same cache (`keys.reactions`, written by a tap and by the live event) through
 * one listener on the query cache, and a row mounts its writes the first time it reacts.
 */

type Listener = () => void;

interface ReactionsWatch {
  subscribe(orgId: string, messageId: string, listener: Listener): () => void;
}

const watches = new WeakMap<QueryClient, ReactionsWatch>();

const watchKey = (orgId: string, messageId: string) => `${orgId}\n${messageId}`;

/** One listener on the query cache for every row of every conversation: it tells only the rows of that message. */
function watchOf(qc: QueryClient): ReactionsWatch {
  const known = watches.get(qc);
  if (known) return known;
  const listeners = new Map<string, Set<Listener>>();
  let off: (() => void) | null = null;
  const watch: ReactionsWatch = {
    subscribe(orgId, messageId, listener) {
      const key = watchKey(orgId, messageId);
      let set = listeners.get(key);
      if (!set) {
        set = new Set();
        listeners.set(key, set);
      }
      set.add(listener);
      // `keys.reactions`: ["org", orgId, "reactions", messageId].
      off ??= qc.getQueryCache().subscribe((event) => {
        const k = event.query.queryKey;
        if (k.length !== 4 || k[0] !== "org" || k[2] !== "reactions") return;
        const hit = listeners.get(watchKey(String(k[1]), String(k[3])));
        if (!hit) return;
        // As a query's own observers are told: after the cache's write, never inside it.
        for (const l of [...hit]) notifyManager.schedule(l);
      });
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(key);
        if (listeners.size === 0) {
          off?.();
          off = null;
        }
      };
    },
  };
  watches.set(qc, watch);
  return watch;
}

const noWatch = () => () => undefined;

/**
 * A message's reactions in the reactions cache (as `useReactions` reads them, never fetched here): undefined until a
 * tap or a live event writes them, and with no message (`messageId` undefined).
 */
export function useCachedReactions(orgId: string, messageId: string | undefined): ReactionCount[] | undefined {
  const qc = useQueryClient();
  const subscribe = useCallback(
    (listener: Listener) => (messageId ? watchOf(qc).subscribe(orgId, messageId, listener) : noWatch()),
    [qc, orgId, messageId],
  );
  const read = useCallback(
    () => (messageId ? qc.getQueryData<ReactionCount[]>(keys.reactions(orgId, messageId)) : undefined),
    [qc, orgId, messageId],
  );
  return useSyncExternalStore(subscribe, read, read);
}

export interface ReactionInput {
  reaction: string;
  on: boolean;
}

type Toggle = (input: ReactionInput) => void;

/**
 * A row's reaction toggle (`useToggleReaction`), mounted the first time the row reacts: a tap that comes before its
 * writes are mounted waits for them, a moment later in the same frame. `node` goes anywhere in the row (it draws
 * nothing).
 */
export function useRowReactionToggle(messageId: string): { toggle: Toggle; node: ReactNode } {
  const writes = useRef<Toggle | null>(null);
  const queued = useRef<ReactionInput[]>([]);
  const [armed, setArmed] = useState(false);
  const toggle = useCallback((input: ReactionInput) => {
    if (writes.current) {
      writes.current(input);
      return;
    }
    queued.current.push(input);
    setArmed(true);
  }, []);
  return {
    toggle,
    node: armed ? <ReactionWrites messageId={messageId} into={writes} queued={queued} /> : null,
  };
}

/** The row's reaction writes, mounted with its first reaction; what was tapped before them goes now. */
function ReactionWrites({
  messageId,
  into,
  queued,
}: {
  messageId: string;
  into: RefObject<Toggle | null>;
  queued: RefObject<ReactionInput[]>;
}) {
  const orgId = useOrgId();
  const toggle = useToggleReaction(orgId, messageId).mutate;
  useImperativeHandle(into, () => toggle, [toggle]);
  useLayoutEffect(() => {
    for (const input of queued.current.splice(0)) toggle(input);
  }, [toggle, queued]);
  return null;
}
