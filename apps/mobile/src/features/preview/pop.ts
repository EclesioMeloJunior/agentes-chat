/** Measuring builds only: the pop walk's ways of moving a view (`app/preview/pop`). */
export const POP_MODES = ["flatten", "reorder"] as const;
export type PopMode = (typeof POP_MODES)[number];

let leave: (() => void) | null = null;

/** The pushed screen's way out: its update and the back, in one turn (`app/preview/pop/detail`). */
export function setPopLeave(next: () => void) {
  leave = next;
  return () => {
    if (leave === next) leave = null;
  };
}

/** What a press on the pushed screen's close would do: run by the walk (`app/preview/pop/index`). */
export function popLeave() {
  leave?.();
}
