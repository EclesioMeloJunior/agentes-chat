import { BoundedMap } from "@agenteschat/ui/bounded-map";

/** Phone originals and the temporary ids of messages still on their way. A new revision, a different
 * workspace, or an unversioned request for the latest file must never pick up an earlier upload. */
export function sentMedia(place: () => string, limit = 500) {
  const copies = new BoundedMap<string, string>(limit);
  const key = (org: string, id: string, version?: number) => JSON.stringify([place(), org, id, version]);
  return {
    remember(org: string, id: string, uri: string, version?: number) {
      copies.set(key(org, id, version), uri);
    },
    get(org: string, id: string | null, version?: number) {
      return id ? copies.get(key(org, id, version)) : undefined;
    },
    forget(org: string, id: string, uri: string, version?: number) {
      const k = key(org, id, version);
      if (copies.get(k) === uri) copies.delete(k);
    },
  };
}
