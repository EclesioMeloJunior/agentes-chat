import { useSyncExternalStore } from "react";
import { readValueSync, STORED, writeValue } from "@/lib/storage";
import { type HomeLayout, parseLayout, serializeLayout } from "./home-layout";

/**
 * Conversas as the person arranged it, kept on this phone (as Recentes or Seções and the collapsed sections), the same
 * in every workspace. One value for the home and for Você › Personalizar Conversas, which stands over it: a change on
 * either shows on both at once.
 */
let layout = parseLayout(readValueSync(STORED.homeLayout));
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const read = () => layout;

export const getHomeLayout = read;

export const useHomeLayout = (): HomeLayout => useSyncExternalStore(subscribe, read, read);

export function setHomeLayout(next: HomeLayout) {
  layout = next;
  void writeValue(STORED.homeLayout, serializeLayout(next));
  for (const cb of listeners) cb();
}
