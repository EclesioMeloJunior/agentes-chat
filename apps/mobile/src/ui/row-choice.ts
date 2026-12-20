import type { OS } from "./type-scale";

/** iOS puts a check at the end. Material shows the kind of choice even before anything is selected. */
export function rowChoice(os: OS, checked: boolean | undefined, many: boolean) {
  if (checked === undefined) return null;
  if (os === "ios") return { role: "button", state: { selected: checked } } as const;
  return { role: many ? "checkbox" : "radio", state: { checked } } as const;
}
