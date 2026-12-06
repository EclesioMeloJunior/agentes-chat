import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sectorHref } from "../../src/features/channel-sectors/logic";

const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8");

describe("a channel's section on the phone (ADR 0260)", () => {
  test("the long press and the ⋯ sheet open Seção, for every channel: the sections are the person's own", () => {
    expect(sectorHref("c 1")).toBe("/channel-sector?channelId=c%201");
    const menus = src("features/channel-sectors/menus.tsx");
    expect(menus).toContain('label: t("sidebarSections.moveTo"),');
    expect(menus).toContain("run: () => router.push(sectorHref(channel.id)),");
    expect(menus).toContain('label: pinned ? t("sidebarFavorites.remove") : t("sidebarFavorites.add"),');
    const sheets = src("features/chat/sheets.tsx");
    expect(sheets).toContain("router.push(sectorHref(channelId));");
    expect(sheets).toContain('label: t("mobile.sections.title"),');
  });

  test("on Android a channel's long press silences it or brings its sound back, right after the pin", () => {
    const menus = src("features/channel-sectors/menus.tsx");
    // Android's swipe does only its first action (the pin): the menu holds the mute there. iOS's swipe keeps it.
    expect(menus).toContain('const MUTE_IN_MENU = Platform.OS === "android";');
    const actions = menus.slice(menus.indexOf("const rowActions = ("), menus.indexOf("const rowMenu = ("));
    expect(actions).toContain('const muted = r.kind === "channel" && r.muted === true;');
    expect(actions).toContain("...(MUTE_IN_MENU && channel");
    expect(actions).toContain('label: t(muted ? "mobile.chats.swipe.unmute" : "mobile.chats.swipe.mute"),');
    expect(actions).toContain("run: () => muteChannel({ channelId: channel.id, muted: !muted }),");
    expect(menus).toContain("const { mutate: muteChannel } = useMuteChannel(orgId);");
    const pin = actions.indexOf('key: "pin",');
    const mute = actions.indexOf('key: "mute" as const,');
    const move = actions.indexOf('key: "move" as const,');
    expect(pin).toBeGreaterThan(-1);
    expect(mute).toBeGreaterThan(pin);
    expect(move).toBeGreaterThan(mute);
    // iOS's own menu reads the same list: the mute's symbol is the system's.
    expect(menus).toContain('symbol: "speaker.slash" as const,');
  });

  test("Seção moves the channel among my sections, makes a new one with it, and steps it inside its section", () => {
    const pick = src("features/channel-sectors/PickSectorScreen.tsx");
    expect(pick).toContain("placeInSection(now.sections ?? [], channelId, sectionId)");
    expect(pick).toContain("addSection(now.sections ?? [], name, [channelId]).sections");
    expect(pick).toContain("moveChannelBy(now.sections ?? [], channelId, delta)");
    // Nothing goes to the server's sectors from here.
    expect(pick).not.toContain("usePlaceChannel");
  });

  test("Conversas' Seções: a closed section keeps its live rows and counts them as one, with no sector's mark", () => {
    const home = src("features/chats/ChatsScreen.tsx");
    expect(home).toContain("kept: section.rows.filter(keptWhenClosed).map((r, i) => rowOf(r, i, true)),");
    expect(home).toContain("count: unread,");
    expect(home).not.toContain("<RoleMark");
    expect(home).toContain("sectorSections(withoutQuietGeneral(pinned.rows, hideGeneral), ownSections ?? [])");
  });
});
