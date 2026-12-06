import type { Link } from "expo-router";
import { NativeLinkPreview, NativeLinkPreviewAction } from "expo-router/build/link/preview/native";
import type { ComponentProps, ReactNode } from "react";
import { Platform, View } from "react-native";

/** The system's symbol beside a menu action. */
export type MenuSymbol = NonNullable<ComponentProps<typeof Link.MenuAction>["icon"]>;

/** A menu action: its words, the system's symbol beside them, and what it does. */
export interface MenuItem {
  key: string;
  label: string;
  icon?: MenuSymbol | undefined;
  destructive?: boolean | undefined;
  onPress: () => void;
}

const noop = () => {};

/**
 * Whether this build has the system's menu views (expo-router's, on iOS with the new architecture, as its own `Link`
 * checks); without them `SystemMenu` hands its content back as it is, and the caller's long press opens the app's sheet.
 */
export const HAS_SYSTEM_MENU =
  Platform.OS === "ios" && !Platform.isTV && (globalThis as { RN$Bridgeless?: boolean }).RN$Bridgeless === true;

/**
 * The system's context menu on what it holds (iOS): hold it and the platform lifts it, dims the rest and shows the
 * actions. No tap goes anywhere: there is no link, the menu is the one thing the hold adds, so a press inside keeps
 * doing what it did (a message opens, a section's header collapses it). Where the platform has no such menu (Android),
 * the content is handed back as it is.
 *
 * expo-router's native menu views, in a plain box around the content: never through its `Link`, whose native view takes
 * `display: contents`. In there the content's laid-out frames went stale as its words changed size (a message opened,
 * shown whole, a table measured), each layer taller than the one holding it: a long message's bubble drew thousands of
 * points of empty space under its words and pushed its file away (seen on a phone and measured layer by layer, the
 * conversation's own row of the right height around them).
 *
 * The menu's views (`SystemMenuActions`) are `actions`: null mounts none, and the platform reads the actions only as
 * its menu shows, from the views there then.
 */
export function SystemMenu({
  actions,
  onArm,
  children,
}: {
  /** The menu's views (`SystemMenuActions`), or null while none are built. */
  actions: ReactNode;
  /** A finger landed on the content: build the menu now, before a hold opens it. */
  onArm?: (() => void) | undefined;
  children: ReactNode;
}) {
  if (!HAS_SYSTEM_MENU) return <>{children}</>;
  return (
    <NativeLinkPreview previewActivationPath={undefined}>
      {/* One plain view for the menu to lift (the content can be a fragment: a pair row, a quote). */}
      <View collapsable={false} onTouchStart={onArm}>
        {children}
      </View>
      {actions}
    </NativeLinkPreview>
  );
}

/** One menu holding the rest, as the system shows it: a palette when given, then each group divided from the next. */
export function SystemMenuActions({
  palette,
  groups,
}: {
  /** One row of small choices at the top (a message's quick reactions): their words, picked one by one. */
  palette?: { label: string; items: readonly string[]; onPick: (item: string) => void } | undefined;
  /** The actions, each group divided from the next. */
  groups: MenuItem[][];
}) {
  return (
    <NativeLinkPreviewAction identifier="menu" title="" onSelected={noop}>
      {palette && palette.items.length > 0 ? (
        <NativeLinkPreviewAction
          identifier="react"
          title={palette.label}
          displayAsPalette
          displayInline
          onSelected={noop}
        >
          {palette.items.map((item) => (
            <NativeLinkPreviewAction
              key={item}
              identifier={`react:${item}`}
              title={item}
              onSelected={() => palette.onPick(item)}
            />
          ))}
        </NativeLinkPreviewAction>
      ) : null}
      {groups
        .filter((g) => g.length > 0)
        .map((group) => (
          <NativeLinkPreviewAction
            key={group[0]?.key ?? ""}
            identifier={`group:${group[0]?.key ?? ""}`}
            title=""
            displayInline
            onSelected={noop}
          >
            {group.map((it) => (
              <NativeLinkPreviewAction
                key={it.key}
                identifier={`item:${it.key}`}
                title={it.label}
                {...(it.icon ? { icon: it.icon } : {})}
                {...(it.destructive ? { destructive: true } : {})}
                onSelected={it.onPress}
              />
            ))}
          </NativeLinkPreviewAction>
        ))}
    </NativeLinkPreviewAction>
  );
}
