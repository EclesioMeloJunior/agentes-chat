import type { TFunction } from "i18next";
import i18next from "i18next";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Dimensions, useWindowDimensions } from "react-native";
import { whenOf } from "../shared/hooks";

/**
 * What every row of a conversation reads alike and that only changes with the app's language or the window: the
 * words (`t`), the language, how times are written (`useWhen`) and the window's width and text size. Read once for
 * the whole app (`RowEnvProvider`, in `AppProviders`): a row read them through `useTranslation`, `useWhen` and
 * `useWindowDimensions` five to seven times on every mount, each building its words and following the language or
 * the window on its own, and the list mounts a row each time it scrolls into view.
 */
export interface RowEnv {
  t: TFunction;
  /** The reader's language (`i18n.language`). */
  language: string;
  /** Times as the lists say them (`useWhen`). */
  when: ReturnType<typeof whenOf>;
  /** The window's width (a pane's is its own: `useLayoutKey`). */
  width: number;
  /** The system's text size. */
  fontScale: number;
}

const RowEnvContext = createContext<RowEnv | null>(null);

/** The rows' environment, read once under the app's language and theme (`AppProviders`). */
export function RowEnvProvider({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "en";
  const { width, fontScale } = useWindowDimensions();
  const value = useMemo<RowEnv>(
    () => ({ t, language, when: whenOf(t, language), width, fontScale }),
    [t, language, width, fontScale],
  );
  return <RowEnvContext.Provider value={value}>{children}</RowEnvContext.Provider>;
}

/** Where nothing provides it (a bare render): the app's i18n as it is now, and the window as it is now. */
let bare: RowEnv | null = null;
function bareEnv(): RowEnv {
  const language = i18next.language || "en";
  const { width, fontScale } = Dimensions.get("window");
  if (!bare || bare.language !== language || bare.width !== width || bare.fontScale !== fontScale) {
    const t = i18next.t.bind(i18next) as TFunction;
    bare = { t, language, when: whenOf(t, language), width, fontScale };
  }
  return bare;
}

/** The rows' environment (`RowEnv`). */
export const useRowEnv = (): RowEnv => useContext(RowEnvContext) ?? bareEnv();

/** `useTranslation` for a row: the app's one `t` and language (`RowEnv`). */
export function useRowT(): { t: TFunction; language: string } {
  const env = useRowEnv();
  return { t: env.t, language: env.language };
}
