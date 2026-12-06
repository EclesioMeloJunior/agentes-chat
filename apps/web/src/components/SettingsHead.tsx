import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/** The settings page's one header's action room: every entry draws its title there, then its tabs. */
export const SettingsHeadSlot = createContext<HTMLElement | null>(null);

/** A section's own actions (Invite, Saved, Create a role) on the settings page's header, beside the entry's title. */
export function SettingsHeadActions({ children }: { children: ReactNode }) {
  const slot = useContext(SettingsHeadSlot);
  return slot ? createPortal(children, slot) : null;
}
