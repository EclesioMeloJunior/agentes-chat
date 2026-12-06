import { createAnalytics } from "@agenteschat/analytics";
import { createNativeTracker, type NativeKey } from "@agenteschat/analytics/native";
import { type ApiClient, useApi, useAuthConfig, useMe } from "@agenteschat/client";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { useGlobalSearchParams, useSegments } from "expo-router";
import { useEffect } from "react";
import { AppState, Dimensions, Platform } from "react-native";
import { screenPath } from "./screen-path";
import { readValueSync, STORED, writeValue, writeValueSync } from "./storage";

/**
 * The phone app's product analytics (`@agenteschat/analytics`, ADR 0274), apart from the installation's usage report:
 * its tracker posts to the server the app is on, which forwards to where it collects. What the screens call.
 */
export const analytics = createAnalytics();

const KEYS: Record<NativeKey, string> = {
  visitor: STORED.analyticsVisitor,
  session: STORED.analyticsSession,
  "session-at": STORED.analyticsSessionAt,
  queue: STORED.analyticsQueue,
};

/** The server the app is on now: the tracker sends there, whichever it was made on. */
let api: ApiClient | null = null;

function makeTracker() {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  return createNativeTracker({
    send: (call, body) => (api ? api.account.track(call, body) : Promise.reject(new Error("no server"))),
    storage: {
      read: (key) => readValueSync(KEYS[key]),
      // A removal is synchronous on the preferences' file too (`writeValue` removes before it awaits anything).
      write: (key, value) => (value === null ? void writeValue(KEYS[key], null) : writeValueSync(KEYS[key], value)),
    },
    device: {
      platform: Platform.OS,
      osVersion: String(Platform.Version),
      ...(Constants.expoConfig?.version ? { appVersion: Constants.expoConfig.version } : {}),
      ...(Device.modelName ? { deviceModel: Device.modelName } : {}),
      screen: () => Dimensions.get("screen"),
    },
  });
}

/**
 * Product analytics at the app's root (ADR 0274), only where the server collects: runs the tracker for whoever is here
 * unless the signed-in person turned it off, identifies who signs in, starts a new visitor on signing out, says each
 * screen by its route's template (`screenPath`), and tells the tracker when the app goes to the background and back.
 */
export function useAnalytics() {
  const current = useApi();
  useEffect(() => {
    api = current;
  }, [current]);
  const config = useAuthConfig().data;
  const collects = config ? Boolean(config.productAnalytics) : undefined;
  const me = useMe();
  const user = me.data?.user;
  const personId = me.isPending ? undefined : (user?.id ?? null);
  const allows = user?.productAnalytics !== false;
  useEffect(() => {
    if (collects === undefined || personId === undefined) return;
    analytics.settle({ collects, person: personId ? { id: personId, allows } : null }, makeTracker);
  }, [collects, personId, allows]);

  const segments = useSegments();
  const params = useGlobalSearchParams();
  const path = screenPath(segments, params);
  useEffect(() => {
    if (collects) analytics.view(path);
  }, [collects, path]);

  useEffect(() => {
    let state = AppState.currentState;
    const sub = AppState.addEventListener("change", (next) => {
      const tracker = analytics.tracker();
      if (state === "active" && next !== "active") tracker?.hidden();
      if (state !== "active" && next === "active") tracker?.shown();
      state = next;
    });
    return () => sub.remove();
  }, []);
}
