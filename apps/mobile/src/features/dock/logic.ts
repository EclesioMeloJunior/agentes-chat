import { TAB_ROOTS } from "../links/landing";

/**
 * The places the system's bottom toolbar reaches on the iPhone (`SectionBar`): the tab roots that carry it, what its
 * menu opens, each in a sheet over Chats, and how the app's links reach them there, apart from React Native so it
 * can be tested.
 */

/** The tab roots that carry the toolbar at their foot. Search is the field's own. */
export const DOCK_SECTIONS = ["chats", "drive", "agents", "activity"] as const;
export type DockSection = (typeof DOCK_SECTIONS)[number];

/** Where the tabs can be: one of the roots, or the search. */
export type DockPlace = DockSection | "search";

/**
 * What the button's menu opens, in the order it lists them, each in a sheet over Chats (the base that is always
 * under them); the app store follows Inbox, as on the web's sidebar (ADR 0016 addendum of 2026-12-13), and the
 * workspace's members follow in a group of their own.
 */
export const MENU_SECTIONS = ["drive", "agents", "activity"] as const;
export type MenuSection = (typeof MENU_SECTIONS)[number];

/**
 * What a section sheet shows (`/(sheet)/section/<name>`): the menu's sections, the workspace's members (Membros, the
 * same page Settings opens, for every member: ADR 0090), Apps (what is connected, Settings' page) and the app store
 * (the catalog, where an app is found and connected: ADR 0016 addendum of 2026-12-13).
 */
export const SHEET_SECTIONS = [...MENU_SECTIONS, "members", "connectors", "store"] as const;
export type SheetSection = (typeof SHEET_SECTIONS)[number];

export const isMenuSection = (name: unknown): name is MenuSection =>
  (MENU_SECTIONS as readonly unknown[]).includes(name);

export const isSheetSection = (name: unknown): name is SheetSection =>
  (SHEET_SECTIONS as readonly unknown[]).includes(name);

/** The sheets whose page is a grouped list (Settings' pages, on the grouped gray), not a tab root's plain one. */
export const isGroupedSection = (name: SheetSection | null): boolean =>
  name === "members" || name === "connectors" || name === "store";

/** Each menu section's tab root: on the docked iPhone a link to one opens its sheet instead (`placeOf`). */
export const DOCK_HREF = {
  drive: "/drive",
  agents: "/agents",
  activity: "/activity",
} as const satisfies Record<MenuSection, string>;

/** Each menu row's label, the tab's own. */
export const DOCK_LABEL = {
  drive: "mobile.drive.title",
  agents: "mobile.tabs.agents",
  activity: "mobile.tabs.activity",
} as const satisfies Record<MenuSection, string>;

/**
 * The bar's title over each section sheet: the one its tab root's bar shows (the tab's stack and the screen itself
 * set it), so the screen setting its own changes nothing; Members', Apps' and the app store's for theirs.
 */
export const SECTION_TITLE = {
  drive: "mobile.drive.title",
  agents: "mobile.agents.title",
  activity: "mobile.activity.title",
  members: "members.title",
  connectors: "mobile.connectors.title",
  store: "appStore.title",
} as const satisfies Record<SheetSection, string>;

/**
 * Where a section lands where it opens in no sheet (Android, `androidPlace`): its tab root, or Apps and the app store
 * pushed over the tabs; Members has no place of its own there (You › Work lists it).
 */
export function sectionLanding(name: string | undefined): string {
  if (isMenuSection(name)) return DOCK_HREF[name];
  if (name === "connectors") return "/connectors";
  if (name === "store") return "/connectors/store";
  return "";
}

/**
 * The button's symbol: the places, not one of them. It shows no section since every section opens over Chats, and
 * the system's four squares read as "the places" at the bar's size beside the field, where a list or an ellipsis read
 * as a list's options.
 */
export const PLACES_SYMBOL = "square.grid.2x2";

/**
 * The two copies of the app's screens (`app/(app)/(main,sheet)`, an array group): `(main)`, the screens under the
 * sheets, and `(sheet)`, the same screens inside a section sheet. A link without a group lands in the copy it is
 * opened from (expo-router ranks the routes whose groups match the current ones first); one that names its group lands
 * in that copy only.
 */
export const BASE_GROUP = "(main)";
export const SHEET_GROUP = "(sheet)";

/** A section's first screen inside its sheet (`app/(app)/(main,sheet)/section/[name].tsx`): the sheet's anchor. */
export const SECTION_ROUTE = "section/[name]";

/**
 * A section's sheet: the app's (`/(sheet)/section/<name>`), or under a measuring build's preview (`base`, its
 * `DockBase`), the preview's own (`<base>/section/<name>`). `query` (a file to outline) goes along.
 */
export function sectionSheetHref(name: SheetSection, base = "", query = ""): string {
  const path = base ? `${base}/section/${name}` : `/${SHEET_GROUP}/section/${name}`;
  return query ? `${path}?${query}` : path;
}

/** An href as expo-router takes it: a path with its query, or a pathname with its params. */
export type AnyHref = string | { pathname?: string; params?: object };

/** An href's path, without its query or hash. */
export const pathOfHref = (href: AnyHref): string =>
  (typeof href === "string" ? href : (href.pathname ?? "")).split(/[?#]/)[0] ?? "";

/** `href` with its path replaced, its query and params kept, in the same form (a string, or expo-router's object). */
export function withPath(href: AnyHref, path: string): AnyHref {
  if (typeof href !== "string") return { ...href, pathname: path };
  return `${path}${href.slice(pathOfHref(href).length)}`;
}

/** One of a link's params: in its query (a path), or among its params (expo-router's object). */
function paramOf(href: AnyHref, name: string): unknown {
  if (typeof href !== "string") return (href.params as Record<string, unknown> | undefined)?.[name];
  const query = href.split("#")[0]?.split("?")[1] ?? "";
  return query
    .split("&")
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

/**
 * A conversation's link: the app's main place, it opens on the screens under the sheets, where the lightbox of its
 * pictures also presents. A browser request's bare link (`handoff/[id]`) is none: a screen with nothing to show, it
 * opens where it is followed (from a sheet, inside it) and its own way on (`landOn`) is placed from there, a
 * conversation leaving the sheet with the bare screen in it. Sent under the sheet, it mounted while the sheet was
 * still sliding away, so its way on was placed as if from inside the sheet: the bare screen stayed under the
 * conversation, or Inbox went into the closing sheet and left a spinner with no bar.
 */
const CONVERSATION = /^\/chat\//;

/** A conversation's screen among the app's screens (`app/(app)/(main,sheet)/chat/[channelId].tsx`), by its name. */
export const CONVERSATION_ROUTE = "chat/[channelId]";

/**
 * A conversation as the router tells one from another: its channel, and its thread (the `thread` param), null for the
 * channel itself. A thread and its channel are two conversations.
 */
export interface Conversation {
  channelId: string;
  threadId: string | null;
}

/** From a channel and a `thread` param: missing, empty or the channel's own id is the channel (`chatHref` too). */
const conversation = (channelId: string, thread: unknown): Conversation => ({
  channelId,
  threadId: typeof thread === "string" && thread !== "" && thread !== channelId ? thread : null,
});

const sameConversation = (a: Conversation, b: Conversation) => a.channelId === b.channelId && a.threadId === b.threadId;

/** The conversation a route of the app's screens shows (`CONVERSATION_ROUTE`, by its params); null for any other. */
export function routeConversation(route: { name: string; params?: object }): Conversation | null {
  const params = route.params as { channelId?: unknown; thread?: unknown } | undefined;
  return route.name === CONVERSATION_ROUTE && typeof params?.channelId === "string" && params.channelId !== ""
    ? conversation(params.channelId, params.thread)
    : null;
}

/**
 * The conversation a link opens (`/chat/<id>`, or `/chat/[channelId]` with the id among its params), its thread from
 * its query or its params; null for any other link.
 */
export function hrefConversation(href: AnyHref): Conversation | null {
  const id = /^\/chat\/([^/]+)$/.exec(pathOfHref(href))?.[1];
  const channelId = id === "[channelId]" ? paramOf(href, "channelId") : id;
  return typeof channelId === "string" && channelId !== "" ? conversation(channelId, paramOf(href, "thread")) : null;
}

/** Where a link goes from the screen it is followed on (`placeOf`). */
export type Place =
  /** Where expo-router puts it: in the copy it is followed from. */
  | { kind: "as-is" }
  /** On the screens under the sheets (`path`, with the `(main)` group): the section sheet closes as it opens there. */
  | { kind: "base"; path: string }
  /**
   * The section sheet closes, then the link is followed from the screens under it once it is gone: a tab's root as it
   * asked, a conversation over another one in front there pushed (`push`) whatever it asked (any other way takes the
   * place of the conversation in front, and what a replace meant to replace was in the sheet).
   */
  | { kind: "leave"; path: string; push?: true }
  /** A section's sheet, in place of its hidden tab. */
  | { kind: "sheet"; section: MenuSection };

/** `path` named with the screens under the sheets' group. */
const inBase = (path: string) => (path === "/" ? `/${BASE_GROUP}` : `/${BASE_GROUP}${path}`);

/**
 * Where the app's link `href` goes on this phone, in place of where expo-router alone would put it:
 * - docked (the toolbar stands in the tab bar's place), a section's tab root opens that section's sheet: its tab is
 *   hidden there;
 * - while a section sheet is up, a conversation opens on the screens under it, named with their group (without it,
 *   it would land in the sheet's copy), the sheet closing as it opens. So does a link to the conversation in front
 *   there (`under`: the same channel and thread): the sheet closes over it, and it takes the link's params (a message
 *   to open at);
 * - unless another conversation is in front there (`under`, the conversation in front under the sheets; a thread of
 *   it is another): then the link leaves the sheet and is pushed from the screens under it. In one action the link's
 *   way (a push) holds only for TrueSheet's navigator: expo-router reaches the stack under it with a navigation without
 *   pop, and a conversation in front, whose route has no id of its own, took the new one's params in its place,
 *   dropping out of the way back;
 * - while a section sheet is up, a tab's root (Chats, Search, a section's when not docked) leaves it: the sheet
 *   closes, and the link is followed from the screens under it once it is gone. Followed from the sheet, expo-router
 *   would resolve the screens under it with a navigation that pushes the tabs again over a screen pushed on them;
 * - everything else as it is: inside a sheet it stays there, the routes of the sheet's copy ranked first.
 * A path that names a group already goes where it says.
 */
export function placeOf(href: AnyHref, at: { docked: boolean; sheetUp: boolean; under?: Conversation | null }): Place {
  const path = pathOfHref(href);
  if (path.startsWith("/(")) return { kind: "as-is" };
  if (at.docked) {
    const section = MENU_SECTIONS.find((s) => DOCK_HREF[s] === path);
    if (section) return { kind: "sheet", section };
  }
  if (!at.sheetUp) return { kind: "as-is" };
  if (CONVERSATION.test(path)) {
    const to = hrefConversation(href);
    return at.under && !(to && sameConversation(to, at.under))
      ? { kind: "leave", path: inBase(path), push: true }
      : { kind: "base", path: inBase(path) };
  }
  if ((TAB_ROOTS as readonly string[]).includes(path)) return { kind: "leave", path: inBase(path) };
  return { kind: "as-is" };
}
