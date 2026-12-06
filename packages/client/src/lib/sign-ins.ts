import type { TFunction } from "i18next";
import type { SignInMethod, SignInProvider } from "../api/types";

/** How each sign-in provider writes its own name. */
export const SIGN_IN_NAMES: Record<SignInProvider, string> = { google: "Google", github: "GitHub", apple: "Apple" };

/** A provider's line under its name in Sua conta: linked (as @login for GitHub) or not. */
export const signInStatus = (t: TFunction, p: SignInMethod) =>
  !p.linked ? t("signIns.notLinked") : p.login ? t("signIns.linkedAs", { login: p.login }) : t("signIns.linked");
