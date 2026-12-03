/** What an agent's computer copies this soon after the person's copy keys goes to their clipboard. */
export const COPY_WAIT_MS = 2_000;

/** Where the next copy from the agent's computer is handed in (`nextCopy`), or null while nobody waits for one. */
export type CopySlot = { current: ((text: string) => void) | null };

/** The text handed to `slot` next, or a rejection when none comes within `COPY_WAIT_MS` or it is empty. */
export function nextCopy(slot: CopySlot): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const settle = (text: string) => {
      clearTimeout(timer);
      if (slot.current === settle) slot.current = null;
      if (text) resolve(text);
      else reject(new Error("nothing copied"));
    };
    const timer = setTimeout(() => {
      if (slot.current === settle) slot.current = null;
      reject(new Error("nothing copied"));
    }, COPY_WAIT_MS);
    slot.current = settle;
  });
}
