import { expect, test } from "bun:test";
import { resources } from "@agenteschat/i18n";
import i18next, { type TFunction } from "i18next";
import type { ComputerDevice, CustomServer, CustomTool } from "../src/api/types";
import {
  codingStoreApp,
  codingStoreApps,
  codingStoreSearch,
  isT3Server,
  orcaDevices,
  t3Servers,
} from "../src/lib/coding-store";
import { rankStore } from "../src/lib/store-search";

test("coding apps have their own store keys and open the right setup", () => {
  expect(codingStoreApp("coding:t3")).toMatchObject({
    provider: "t3",
    category: "dev",
    label: "T3 Code",
    target: "mcp",
  });
  expect(codingStoreApp("coding:orca")).toMatchObject({
    provider: "orca",
    category: "dev",
    label: "Orca",
    target: "computer",
  });
  expect(codingStoreApp("t3")).toBeUndefined();
  expect(codingStoreApp("plugin:orca")).toBeUndefined();
});

test("store search finds coding apps by name, CLI, localized category and description", () => {
  const i18n = i18next.createInstance();
  void i18n.init({ lng: "pt-BR", fallbackLng: "en", resources, initAsync: false });
  const t = i18n.t as TFunction;
  const find = (query: string) =>
    rankStore(codingStoreApps, query, (app) => codingStoreSearch(t, app)).map((hit) => hit.item.provider);
  expect(find("T3 Code")[0]).toBe("t3");
  expect(find("t3code")[0]).toBe("t3");
  expect(find("orca-ide")[0]).toBe("orca");
  expect(find("repositorios locais")[0]).toBe("orca");
  for (const query of ["coding", "programacao", "desenvolvimento"]) {
    expect(find(query)).toEqual(expect.arrayContaining(["t3", "orca"]));
  }
});

test("T3 discovery keeps every renamed team account and ignores personal accounts and lookalikes", () => {
  const createdAt = "2026-10-01T12:00:00.000Z";
  const launch: CustomTool = {
    name: "t3_thread_launch",
    description: "Start a thread",
    label: "Start a thread",
    readOnlyHint: false,
    access: null,
    firstSeenAt: createdAt,
  };
  const team: CustomServer = {
    id: "team",
    serverUrl: "https://tools.example.com/mcp",
    label: "Build box",
    authType: "oauth",
    tools: [launch],
    reviewedAt: null,
    createdAt,
  };
  const other = { ...team, id: "other", ownerUserId: null, label: "Project B" };
  const personal = { ...team, id: "personal", ownerUserId: "sam" };
  const lookalike = { ...team, id: "fake", label: "T3 Code", tools: [{ ...launch, name: "t3_thread_launch_preview" }] };
  expect(isT3Server({ ...lookalike, tools: [] })).toBe(false);
  expect(t3Servers([personal, team, lookalike, other])).toEqual([team, other]);
});

const mac: ComputerDevice = {
  id: "mac",
  machineKind: "connected",
  name: "Build box",
  os: "darwin",
  arch: "arm64",
  hostname: "build",
  cpus: 12,
  memoryGb: 36,
  ownerUserId: "sam",
  belongsToWorkspace: false,
  spill: { own: true },
  systemMode: false,
  audience: { mode: "owner", userIds: [], roleIds: [] },
  status: { kind: "ready" },
  maxTasks: 1,
  toolchains: { orca: "1.0" },
  lastSeenAt: null,
  mayUse: true,
  mayManage: true,
  phones: [],
};

test("Orca needs both computer access and explicit command access, including on older servers", () => {
  expect(
    orcaDevices([mac, { ...mac, commandsAllowed: false }, { ...mac, commandsAllowed: true, mayUse: false }]),
  ).toEqual([]);
});

test("Orca recognizes each platform's IDE and excludes the Linux screen reader and empty toolchains", () => {
  const darwin = { ...mac, commandsAllowed: true };
  const linux = { ...darwin, id: "linux", os: "linux", toolchains: { "orca-ide": "1.0" } };
  expect(
    orcaDevices([
      darwin,
      { ...darwin, os: "linux" },
      { ...darwin, toolchains: {} },
      { ...darwin, toolchains: { orca: "" } },
      { ...linux, os: "win32" },
      linux,
    ]),
  ).toEqual([darwin, linux]);
});
