import { expect, test } from "bun:test";
import { resources } from "@agenteschat/i18n";
import i18next, { type TFunction } from "i18next";
import type { AppNotification } from "../src/api/types";
import { newSignInLine } from "../src/lib/devices";
import { normalizeUserCode, systemOfUserAgent } from "../src/lib/machines";
import { openTarget } from "../src/lib/notifications";
import { signInLink } from "../src/lib/server";

const tFor = (lng: string) => {
  const instance = i18next.createInstance();
  void instance.init({ lng, fallbackLng: "en", resources, initAsync: false });
  return instance.t.bind(instance) as TFunction;
};

const notice = (latest: AppNotification["latest"]) =>
  ({ kind: "new_sign_in", source: {}, latest, actors: [] }) as unknown as AppNotification;

test("a new sign-in says what the device said of itself, and opens Your account", () => {
  const en = tFor("en");
  const chrome = notice({ reason: "code", browser: "chrome 142", os: "windows", ip: "203.0.113.7" });
  expect(newSignInLine(en, chrome)).toBe("New sign-in to your account: Chrome 142 · Windows · 203.0.113.7");
  expect(newSignInLine(tFor("pt-BR"), notice({ reason: "link", browser: "app", os: "iOS" }))).toBe(
    "Nova entrada na sua conta: app agentes · iOS",
  );
  expect(newSignInLine(en, notice({}))).toBe("Your account signed in on another device");
  expect(newSignInLine(en, notice({ reason: "github", title: "eve-gh" }))).toBe(
    "GitHub account @eve-gh was linked to your account. Not you? Unlink it in your account.",
  );
  expect(openTarget(chrome)).toEqual({ to: "/org/$orgId/settings/$section", params: { section: "account" } });
});

test("the device's system from its user agent; the code as typed; the token only in the link's fragment", () => {
  expect(systemOfUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iOS");
  expect(systemOfUserAgent("Mozilla/5.0 (Linux; Android 15)")).toBe("Android");
  expect(systemOfUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("darwin");
  expect(systemOfUserAgent("curl/8.0")).toBeNull();
  expect(normalizeUserCode(" abcd-efgh ")).toBe("ABCDEFGH");
  expect(signInLink("https://box.example.com/", "t/k+n")).toBe(
    "https://box.example.com/desktop/handover#token=t%2Fk%2Bn",
  );
});
