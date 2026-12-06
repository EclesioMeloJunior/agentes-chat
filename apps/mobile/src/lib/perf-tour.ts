import { DOCK_HREF, type MenuSection } from "../features/dock/logic";

/**
 * The measuring walk's steps (`perf-watch`, with `-perfTour <conversation id>`), apart from React Native so they can be
 * tested: the conversation opened and left twice, the places in turn, then the conversation once more. Where the tab
 * bar shows, a place is a tab switch (`tab.*`). On the iPhone's toolbar the sections' tabs are hidden and a link to one
 * opens its sheet over Chats instead (`placeOf`), so a tab switch no longer runs there and its numbers measured the
 * sheets under a tab's name: each section's sheet opens and closes with back (`sheet.*`), Chats being the base under
 * every sheet.
 */
export type TourStep =
  /** The conversation pushed. */
  | { name: string; go: "chat" }
  /** Back: off the conversation, or a section's sheet closed. */
  | { name: string; go: "back" }
  /** A tab's root, through the app's router. */
  | { name: string; go: "tab"; href: string }
  /** A section's sheet over Chats (`openSectionSheet`). */
  | { name: string; go: "sheet"; section: MenuSection };

/** The conversation opened and left (its `n`th time). */
const conversation = (n: number): TourStep[] => [
  { name: `openChat${n}`, go: "chat" },
  { name: `back${n}`, go: "back" },
];

/** A tab switch: to a section's tab, or (`chats`) to Chats'. */
const tab = (name: string, section: MenuSection | "chats"): TourStep => ({
  name: `tab.${name}`,
  go: "tab",
  href: section === "chats" ? "/" : DOCK_HREF[section],
});

/** A section's sheet opened, then closed with back. */
const sheet = (name: string, section: MenuSection): TourStep[] => [
  { name: `sheet.${name}`, go: "sheet", section },
  { name: `sheet.${name}.back`, go: "back" },
];

/**
 * The walk where the tab bar shows (`docked` false) or on the iPhone's toolbar: the same places in the same order
 * (Agents, Inbox, Drive, then Agents again once drawn), as tab switches with Chats' tab among them, or as sheets each
 * closed with back before the next opens.
 */
export function tourSteps(docked: boolean): TourStep[] {
  const places = docked
    ? [
        ...sheet("agents", "agents"),
        ...sheet("activity", "activity"),
        ...sheet("drive", "drive"),
        ...sheet("agents2", "agents"),
      ]
    : [
        tab("agents", "agents"),
        tab("activity", "activity"),
        tab("drive", "drive"),
        tab("chats", "chats"),
        tab("agents2", "agents"),
        tab("chats2", "chats"),
      ];
  return [...conversation(1), ...conversation(2), ...places, ...conversation(3)];
}
