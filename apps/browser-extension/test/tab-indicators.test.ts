import { expect, test } from "bun:test";
import { TabIndicators } from "../src/tab-indicators";

const dev = { name: "Dev", color: "sky", face: [] };
type Tab = { windowId: number; groupId: number; pinned?: boolean; splitViewId?: number };
type Group = { id: number; windowId: number; title?: string; color?: string; shared?: boolean };

function browser() {
  const tabs = new Map<number, Tab>();
  const groups = new Map<number, Group>();
  const titles = new Map<number, string>();
  const session: { tabIndicators?: unknown } = {};
  let next = 100;
  const add = (tabId: number, options: Partial<Tab> = {}) => {
    const tab = { windowId: 1, groupId: -1, ...options };
    tabs.set(tabId, tab);
    return tab;
  };
  const get = (id: number) => {
    const tab = tabs.get(id);
    if (!tab) throw new Error("Tab closed");
    return tab;
  };
  const api = {
    tabs: {
      get: async (id: number) => ({ ...get(id) }),
      group: async ({ tabIds, groupId }: { tabIds: number; groupId?: number }) => {
        const tab = get(tabIds);
        const id = groupId ?? next++;
        if (groupId === undefined) groups.set(id, { id, windowId: tab.windowId });
        tab.groupId = id;
        return id;
      },
      ungroup: async (id: number) => {
        const tab = get(id);
        const group = tab.groupId;
        tab.groupId = -1;
        if (![...tabs.values()].some((t) => t.groupId === group)) groups.delete(group);
      },
    },
    tabGroups: {
      get: async (id: number) => groups.get(id),
      update: async (id: number, changes: Partial<Group>) => {
        const group = groups.get(id);
        if (group) Object.assign(group, changes);
      },
    },
    i18n: { getMessage: () => "Open agentes.chat" },
    action: {
      setTitle: async ({ tabId, title }: { tabId: number; title: string }) => titles.set(tabId, title),
      setIcon: async () => {},
    },
    storage: { session: { get: async () => session, set: async (value: object) => Object.assign(session, value) } },
  };
  const start = (options: object = {}) => new TabIndicators({ ...api, ...options } as unknown as typeof chrome);
  return { add, tabs, groups, titles, session, api, start, indicators: start() };
}

test("concurrent shares reuse one native group per agent and window, never a matching name", async () => {
  const { add, groups, indicators, titles } = browser();
  groups.set(7, { id: 7, windowId: 1, title: "Dev - agentes.chat", color: "blue" });
  const first = add(1);
  const second = add(2);
  const other = add(3);
  const separate = add(4, { windowId: 2 });
  await Promise.all([1, 2, 3, 4].map((id) => indicators.show(id, id === 3 ? "other" : "dev", dev)));
  expect(groups.size).toBe(4);
  expect(first.groupId).not.toBe(7);
  expect(groups.get(first.groupId)).toMatchObject({ title: "Dev - agentes.chat", color: "blue" });
  expect(titles.get(1)).toBe("Dev - agentes.chat");
  expect(second.groupId).toBe(first.groupId);
  expect(other.groupId).not.toBe(first.groupId);
  expect(separate.groupId).not.toBe(first.groupId);
  await indicators.clear(1);
  expect(first.groupId).toBe(-1);
  expect(titles.get(1)).toBe("Open agentes.chat");
  expect(groups.has(second.groupId)).toBe(true);
});

test("a pinned, split or already grouped tab only gets the toolbar indicator", async () => {
  const { add, titles, indicators, groups } = browser();
  const personal = add(1, { groupId: 7 });
  add(2, { pinned: true });
  add(3, { splitViewId: 0 });
  for (const id of [1, 2, 3]) {
    await indicators.show(id, "dev", dev);
    expect(titles.get(id)).toBe("Dev - agentes.chat");
    await indicators.clear(id);
  }
  expect(personal.groupId).toBe(7);
  expect(groups.size).toBe(0);
});

test("navigation and cleanup respect manual moves, renamed groups and shared groups", async () => {
  const { add, groups, indicators } = browser();
  const a = add(1);
  const b = add(2);
  const c = add(3);
  const d = add(4);
  await indicators.show(1, "dev", dev);
  const old = a.groupId;
  a.groupId = 9;
  await indicators.show(1, "dev", dev);
  await indicators.show(2, "dev", dev);
  expect(b.groupId).not.toBe(old);
  groups.set(b.groupId, { id: b.groupId, windowId: 1, title: "Research", color: "blue" });
  await indicators.show(3, "dev", dev);
  expect(c.groupId).not.toBe(b.groupId);
  groups.set(c.groupId, { id: c.groupId, windowId: 1, title: "Dev - agentes.chat", color: "blue", shared: true });
  await indicators.show(4, "dev", dev);
  expect(d.groupId).not.toBe(c.groupId);
  await indicators.clear(1);
  expect(a.groupId).toBe(9);
  d.groupId = -1;
  await indicators.show(4, "dev", dev);
  expect(d.groupId).toBe(-1);
});

test("moving the new tab during a group lookup cancels grouping, including on release", async () => {
  const { add, indicators, api, groups } = browser();
  add(1);
  const next = add(2);
  await indicators.show(1, "dev", dev);
  api.tabGroups.get = async (id) => {
    next.groupId = 7;
    return groups.get(id);
  };
  await indicators.show(2, "dev", dev);
  expect(next.groupId).toBe(7);
  await indicators.clear(2);
  expect(next.groupId).toBe(7);
});

test("another Chromium browser can omit groups or fail to label one without breaking the toolbar", async () => {
  const { add, api, groups, start, titles } = browser();
  const first = add(1);
  await start({ tabGroups: undefined }).show(1, "dev", dev);
  expect(first.groupId).toBe(-1);
  expect(titles.get(1)).toBe("Dev - agentes.chat");
  const second = add(2);
  api.tabGroups.update = async () => {
    throw new Error("Unavailable");
  };
  await start().show(2, "dev", dev);
  expect(second.groupId).toBe(-1);
  expect(groups.size).toBe(0);
  expect(titles.get(2)).toBe("Dev - agentes.chat");
});

test("the session records only IDs and a worker restart cleans only tabs still in their original group", async () => {
  const { add, session, indicators, tabs, start, titles } = browser();
  const first = add(1);
  const moved = add(2);
  add(3);
  for (const id of [1, 2, 3]) await indicators.show(id, "dev", dev);
  expect(session.tabIndicators).toEqual([1, 2, 3].map((tabId) => ({ tabId, groupId: first.groupId })));
  moved.groupId = 8;
  tabs.delete(3);
  await start().restore();
  expect(first.groupId).toBe(-1);
  expect(moved.groupId).toBe(8);
  expect(titles.get(2)).toBe("Open agentes.chat");
  expect(session.tabIndicators).toEqual([]);
});

test("a takeover queued during group creation leaves no group or agent title behind", async () => {
  const { add, titles, session, indicators, groups } = browser();
  add(1);
  await Promise.all([indicators.show(1, "dev", dev), indicators.clear(1)]);
  expect(groups.size).toBe(0);
  expect(titles.get(1)).toBe("Open agentes.chat");
  expect(session.tabIndicators).toEqual([]);
});

test("long names keep whole glyphs and strip direction overrides, custom colors use the closest preset", async () => {
  const { add, titles, groups, indicators } = browser();
  const tab = add(1);
  const name = "👩🏾‍💻".repeat(19);
  await indicators.show(1, "agent", { ...dev, name: ` \u202e${name}\n `, color: "#555555" });
  expect(groups.get(tab.groupId)).toMatchObject({ title: `${"👩🏾‍💻".repeat(17)}… - agentes.chat`, color: "grey" });
  expect(titles.get(1)).toBe(`${name} - agentes.chat`);
});
