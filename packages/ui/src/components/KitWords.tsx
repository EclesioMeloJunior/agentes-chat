import { createContext, type ReactNode, useContext } from "react";

/**
 * The few words the kit's own frames say (a close button's name, a ⋯'s, an ⓘ's, the line a dirty dialog shows before
 * it closes, a resize handle's hint), in the person's language. The app sets them once at its root; a test or a screen
 * without them reads English.
 */
export interface KitWordsValue {
  close: string;
  more: string;
  discardChanges: string;
  discard: string;
  keepEditing: string;
  /** An ⓘ's name beside a label: "About Time zone" (English when an app gives none). */
  about?: (label: string) => string;
  /** A resize handle's tooltip (`ResizeHandle`), how to drag it and put it back (English when an app gives none). */
  resizeHint?: string;
}

/** The resize handle's hint where an app's words leave it out. */
export const ENGLISH_RESIZE_HINT = "Drag to resize · double-click to reset";

const ENGLISH: KitWordsValue = {
  close: "Close",
  more: "More options",
  discardChanges: "Discard changes?",
  discard: "Discard",
  keepEditing: "Keep editing",
  about: (label) => `About ${label}`,
  resizeHint: ENGLISH_RESIZE_HINT,
};

const KitWordsContext = createContext<KitWordsValue>(ENGLISH);

export function KitWords({ value, children }: { value: KitWordsValue; children: ReactNode }) {
  return <KitWordsContext.Provider value={value}>{children}</KitWordsContext.Provider>;
}

export const useKitWords = () => useContext(KitWordsContext);
