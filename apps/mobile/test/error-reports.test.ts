import { afterAll, afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import * as reports from "@agenteschat/adapters/error-reports";
import { NetworkError } from "@agenteschat/client";
import "./app-state";

mock.module("expo-constants", () => ({ default: {} }));
mock.module("expo-device", () => ({
  isDevice: true,
  brand: "Apple",
  manufacturer: "Apple",
  modelId: "iPhone17,1",
  modelName: "iPhone 16 Pro",
  deviceName: "Ana's iPhone",
  supportedCpuArchitectures: ["arm64e"],
  osName: "iOS",
  osVersion: "26.1",
  osBuildId: null,
}));

const fake = reports.createFakeErrorReporter();
const created = spyOn(reports, "createErrorReporter").mockResolvedValue(fake);
const { catchGlobalErrors, deviceContexts, reportError, reportsOn, startErrorReports, xcodeVersion } = await import(
  "../src/lib/error-reports"
);
const Constants = (await import("expo-constants")).default as { expoConfig?: unknown };
const { Platform } = (await import("react-native")) as unknown as { Platform: { constants?: unknown } };

type Tracker = { allRejections: boolean; onUnhandled: (id: number, error: unknown) => void };
const g = globalThis as { HermesInternal?: unknown };

afterEach(() => {
  delete g.HermesInternal;
  fake.reports.length = 0;
});
afterAll(() => created.mockRestore());

describe("phone error reports: off unless the server names where they go", () => {
  it("a server with no reports configured gets none, and what waited is dropped", async () => {
    reportError(new Error("before the server answered"));
    await startErrorReports(null);
    reportError(new Error("after"));
    expect(reportsOn()).toBe(false);
    expect(fake.reports).toHaveLength(0);
  });
});

describe("phone error reports: promises nobody awaited", () => {
  it("in a release build, Hermes's unhandled rejections are reported, the network's are not", async () => {
    let tracker: Tracker | undefined;
    g.HermesInternal = {
      enablePromiseRejectionTracker: (options: Tracker) => {
        tracker = options;
      },
    };
    catchGlobalErrors(true);
    expect(tracker?.allRejections).toBe(true);
    await startErrorReports({ dsn: "https://public@errors.example.com/1", environment: "test", release: "" });
    const bug = new Error("boom");
    tracker?.onUnhandled(1, bug);
    tracker?.onUnhandled(2, new NetworkError(new Error("offline")));
    tracker?.onUnhandled(3, new Error("fetch failed: The Internet connection appears to be offline."));
    expect(fake.reports).toHaveLength(1);
    expect(fake.reports[0]?.error).toBe(bug);
    expect(fake.reports[0]?.unhandled).toBe(true);
    expect(fake.reports[0]?.tags).toMatchObject({ rejection: true, os: "ios" });
  });

  it("a dev build keeps React Native's own tracker", () => {
    let called = false;
    g.HermesInternal = {
      enablePromiseRejectionTracker: () => {
        called = true;
      },
    };
    catchGlobalErrors(false);
    expect(called).toBe(false);
  });
});

describe("phone error reports: the phone and the build they came from", () => {
  afterEach(() => {
    delete Constants.expoConfig;
    delete Platform.constants;
  });

  it("Xcode's version number reads as people say it", () => {
    expect(xcodeVersion("1620")).toBe("16.2");
    expect(xcodeVersion("2601")).toBe("26.0.1");
    expect(xcodeVersion("1000")).toBe("10.0");
  });

  it("every report carries the model, the system, the app's build and the toolchain, never the phone's name", async () => {
    Constants.expoConfig = {
      version: "0.1.16",
      sdkVersion: "58.0.0",
      ios: { buildNumber: "42", bundleIdentifier: "chat.agentes.app" },
      extra: { xcode: { version: "2610", build: "17B55" } },
    };
    Platform.constants = { reactNativeVersion: { major: 0, minor: 88, patch: 0 } };
    expect(deviceContexts()).toEqual({
      device: {
        model: "iPhone 16 Pro",
        model_id: "iPhone17,1",
        manufacturer: "Apple",
        brand: "Apple",
        arch: "arm64e",
        simulator: false,
      },
      os: { name: "iOS", version: "26.1", build: undefined },
      app: { app_identifier: "chat.agentes.app", app_version: "0.1.16", app_build: "42" },
      build: { expo_sdk: "58.0.0", react_native: "0.88.0", xcode: "26.1", xcode_build: "17B55" },
    });
    expect(JSON.stringify(deviceContexts())).not.toContain("Ana");

    await startErrorReports({ dsn: "https://public@errors.example.com/1", environment: "test", release: "" });
    expect(created.mock.lastCall?.[0]).toMatchObject({
      release: "mobile@0.1.16+42",
      contexts: { device: { model: "iPhone 16 Pro" }, build: { xcode: "26.1" } },
    });
  });
});
