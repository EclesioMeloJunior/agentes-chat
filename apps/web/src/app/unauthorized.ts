import type { QueryClient } from "@tanstack/react-query";
import type { RegisteredRouter } from "@tanstack/react-router";
import type { i18n as I18n } from "i18next";
import type { ToastStore } from "@/lib/toast";

/**
 * A 401 anywhere means the session ended: nothing cached of it stays, and the sign-in shows, saying why, then leads
 * back here. At the sign-in already there is nothing to do: a 401 there is an answer to what the page itself asked.
 * A page opened from an outside chat's link (`/v`, ADR 0187 §12) needs no session: an old one of this browser ending
 * there (its saved snapshot found no session behind it) only drops what it held, and the page stays.
 */
export function backToSignIn(app: {
  router: RegisteredRouter;
  queryClient: QueryClient;
  toasts: ToastStore;
  i18n: I18n;
}) {
  const { pathname, search } = app.router.history.location;
  if (pathname.startsWith("/login")) return;
  if (pathname === "/v" || pathname.startsWith("/v/")) {
    app.queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "surface-view" });
    return;
  }
  app.queryClient.clear();
  void app.router.navigate({ to: "/login", search: { redirect: pathname + search } });
  app.toasts.show(app.i18n.t("common.signedOut"));
}
