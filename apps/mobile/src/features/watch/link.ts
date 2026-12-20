import { requireOptionalNativeModule } from "expo";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";
import { useSessionCookie } from "@/lib/auth";
import { usePlace, useServer } from "@/lib/server";

/**
 * The Apple Watch app (ADR 0279) talks to the server on its own, with the session this phone is signed in with: the
 * phone hands it over through modules/watch-link (WatchConnectivity), whenever the server, the session or the language
 * changes, and takes it back when the person signs out. A build without the module (Android, an older build) hands
 * nothing.
 */
interface WatchLinkNative {
  share(context: Record<string, string>): void;
  clear(): void;
  status(): { paired: boolean; installed: boolean };
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<WatchLinkNative>("WatchLink") : null;

/** What the watch is handed: the server it talks to, the session's cookie and the language it words things in. */
export function watchContext(server: string, cookie: string, locale: string): Record<string, string> | null {
  if (!server || !cookie) return null;
  return { server: server.replace(/\/+$/, ""), cookie, locale };
}

/** Keeps the watch on the session the phone is on (mounted once, in the signed-in app). */
export function useWatchLink() {
  const place = usePlace();
  const server = useServer();
  const cookie = useSessionCookie(place);
  const { i18n } = useTranslation();
  useEffect(() => {
    const context = watchContext(server, cookie ?? "", i18n.language);
    if (native && context) native.share(context);
  }, [server, cookie, i18n.language]);
}

/** Signed out: the watch forgets its session (the signed-in app hands it the next one, if any). */
export function clearWatchLink() {
  native?.clear();
}
