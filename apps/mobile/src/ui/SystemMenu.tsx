import type { Link } from "expo-router";
import {
  NativeLinkPreview,
  NativeLinkPreviewAction,
  NativeLinkPreviewContent,
} from "expo-router/build/link/preview/native";
import { type ComponentProps, type ComponentRef, type ReactNode, useEffect, useMemo, useRef } from "react";
import { Platform, View } from "react-native";
import { OWN_HOLD } from "./HoldButton";
import { menuClose, menuHold } from "./menu-hold";

export function useMenuClose() {
  const menu = useMemo(menuClose, []);
  useEffect(() => menu.cancel, [menu]);
  return menu;
}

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
 * its menu shows, from the views there then. `preview` (`SystemMenuPreview`) is shown over the menu in place of the
 * content lifted whole: content much taller than the screen lifted whole sat under the menu, the menu over half of it.
 */
export function SystemMenu({
  actions,
  preview,
  onArm,
  onSize,
  onClosed,
  nested,
  children,
}: {
  /** The menu's views (`SystemMenuActions`), or null while none are built. */
  actions: ReactNode;
  /** What the menu shows in place of the content (`SystemMenuPreview`), or null: the content itself, lifted. */
  preview?: ReactNode;
  /** A finger rested on the content: build the menu before a hold opens it. */
  onArm?: (() => void) | undefined;
  /** The content's size, measured just before a hold opens the menu. */
  onSize?: ((size: { width: number; height: number }) => void) | undefined;
  /** The menu is gone from the screen (its closing animation over). */
  onClosed?: (() => void) | undefined;
  /** A file inside a message. Only the inner menu should prepare and lift its content. */
  nested?: boolean;
  children: ReactNode;
}) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const touch = useMemo(() => {
    if (!HAS_SYSTEM_MENU || !(onArm || onSize)) return;
    return menuHold(() => {
      onArm?.();
      if (onSize) box.current?.measure((_x, _y, width, height) => onSize({ width, height }));
    });
  }, [onArm, onSize]);
  useEffect(() => touch?.onTouchCancel, [touch]);
  if (!HAS_SYSTEM_MENU) return <>{children}</>;
  return (
    <NativeLinkPreview previewActivationPath={undefined} onPreviewDidClose={onClosed}>
      {/* One plain view for the menu to lift (the content can be a fragment: a pair row, a quote). */}
      {/* The native menu ignores a hold on a marked descendant, stopping its search at its own host. */}
      <View
        ref={box}
        collapsable={false}
        testID={nested ? OWN_HOLD : undefined}
        {...touch}
        onTouchStart={
          nested
            ? (event) => {
                event.stopPropagation();
                touch?.onTouchStart(event);
              }
            : touch?.onTouchStart
        }
      >
        {children}
      </View>
      {preview}
      {actions}
    </NativeLinkPreview>
  );
}

/**
 * What the system's menu shows in place of the content it would lift (`SystemMenu`'s `preview`): the caller's view, in
 * the platform's rounded platter over the menu, at `width` × `height` (the height measured from the view itself).
 */
export function SystemMenuPreview({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  return (
    <NativeLinkPreviewContent style={{ width, height }} preferredContentSize={{ width, height }}>
      {children}
    </NativeLinkPreviewContent>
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
