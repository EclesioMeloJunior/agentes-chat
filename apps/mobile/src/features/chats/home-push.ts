import { isSafeId } from "../shared/logic";

const CHAT = "chat/[channelId]";

/**
 * The conversation already supplies its own clear bar. On iOS 26, animating a second
 * header and the transition shadow held up the first moving frame. Use the native
 * stack's simpler slide for a plain conversation. The stack still owns interactive
 * back, cancellation and the system's reduced-motion transition.
 */
export function conversationSlide(
  stack: "main" | "sheet",
  iosVersion: number,
  reducedMotion: boolean,
  params: object | undefined,
) {
  if (stack !== "main" || !(iosVersion >= 26) || reducedMotion || !params) return;
  if (!("channelId" in params) || !isSafeId(params.channelId)) return;
  if ("thread" in params || "m" in params || "end" in params || "handoff" in params || "still" in params) return;
  return { animation: "simple_push", animationDuration: 300, fullScreenGestureShadowEnabled: false } as const;
}

/** Only the navigation methods needed to follow a row on the Chats tab. */
interface Navigator {
  isFocused(): boolean;
  getParent(): Navigator | undefined;
  getState():
    | {
        key: string;
        type?: string | undefined;
        index: number;
        routes: readonly { name: string }[];
        routeNames: readonly string[];
      }
    | undefined;
  dispatchSync?(action: {
    type: "NAVIGATE";
    target: string;
    payload: { name: string; params: { channelId: string } };
  }): void;
}

let home: Navigator | undefined;

/** Held only by the focused, single-pane Chats tab, never a screen in a sheet. */
export function holdChatsHome(navigation: Navigator) {
  home = navigation;
  return () => {
    if (home === navigation) home = undefined;
  };
}

/**
 * A plain conversation from the Chats tab has a known destination in the stack immediately above the
 * tabs. Give that navigator the same action directly on release. A URL would go through the router's
 * queue, another React commit and an effect before it reached this stack. Check the active route again
 * at press time. The caller keeps the link for any other layout, a sheet, a thread or a native preview.
 */
export function openFromChatsHome(channelId: string, route?: (reason: string) => void): boolean {
  if (!home?.isFocused() || !isSafeId(channelId)) {
    route?.(!home ? "noHome" : "notAtHome");
    return false;
  }
  const stack = home.getParent()?.getParent();
  const state = stack?.getState();
  // Expo Router seeds the initial route tree before it knows each navigator's type. The mounted
  // stack already declares its routes and key. Its type can stay unset until the first navigation.
  if (
    !stack?.dispatchSync ||
    !state?.key ||
    (state.type !== undefined && state.type !== "stack") ||
    state.index !== 0 ||
    state.routes.length !== 1 ||
    state.routes[0]?.name !== "(tabs)" ||
    !state.routeNames.includes(CHAT)
  ) {
    route?.(
      !stack?.dispatchSync
        ? "noDispatch"
        : !state?.key || (state.type !== undefined && state.type !== "stack")
          ? "noStack"
          : state.index !== 0 || state.routes.length !== 1
            ? "anotherScreen"
            : "otherStack",
    );
    return false;
  }
  route?.("direct");
  stack.dispatchSync({ type: "NAVIGATE", target: state.key, payload: { name: CHAT, params: { channelId } } });
  return true;
}
