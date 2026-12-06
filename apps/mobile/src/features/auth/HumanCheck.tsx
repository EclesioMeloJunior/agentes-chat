import { useAuthConfig } from "@agenteschat/client";
import { createHumanCheck, type HumanAction, type HumanCheck } from "@agenteschat/client/lib/human-check";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type AccessibilityActionEvent,
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { scheduleOnRN } from "react-native-worklets";
import { useServer } from "@/lib/server";
import { CENTER } from "@/ui/auth/AuthScaffold";
import { Button } from "@/ui/Button";
import { sheetColors, withAlpha } from "@/ui/palette";
import { ANDROID_SHEET, SHEET_TOP } from "@/ui/Sheet";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import {
  CheckCancelled,
  type CheckPage,
  checkEvent,
  FRESH_PAGE,
  humanCheckEvent,
  humanCheckOrigins,
  humanCheckStays,
  humanCheckUrl,
  loadsAgain,
  SHEET_INSET,
  SHEET_PADDING,
  widgetBox,
} from "./human-check";

const ANDROID = Platform.OS === "android";

/**
 * The bot check of a public form (ADR 0075), when the server has a site key: Cloudflare Turnstile in a WebView on
 * the server's own `/human-check.html`, so Cloudflare sees the server's host. Hidden at one pixel, it makes a token
 * before the person presses anything. When Cloudflare wants a click while a call waits for the token, the same
 * WebView rises as a sheet with Cancel, which ends that call quietly. `view` goes in `AuthScaffold`'s `overlay`,
 * outside the steps, so a step's change never reloads it. `check` is null without a site key or an `action`.
 */
export function useHumanCheck(action: HumanAction | null): { check: HumanCheck | null; view: ReactNode } {
  const { t, i18n } = useTranslation();
  const { colors, shadows, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const server = useServer();
  const siteKey = useAuthConfig().data?.turnstileSiteKey ?? null;
  const url =
    siteKey && action ? humanCheckUrl(server, { siteKey, action, theme: scheme, language: i18n.language }) : null;
  // A page and its tokens per action: a token passes only for the action it was made for.
  const tokens = useMemo(() => (url ? createHumanCheck() : null), [url]);
  const page = useRef<CheckPage>(FRESH_PAGE);
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(0);
  // Bumped for a new WebView: when the system ends the page's process (after a long while in the background), and
  // when a press finds the page broken.
  const [life, setLife] = useState(0);
  const web = useRef<WebView<object>>(null);
  const cancels = useRef(new Set<() => void>());
  const stop = () => {
    for (const cancel of cancels.current) cancel();
  };
  const settle = (next: CheckPage) => {
    page.current = next;
    setAsking(next.asking);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a fresh page for new tokens, and the calls on the old end
  useEffect(() => {
    settle(FRESH_PAGE);
    return stop;
  }, [tokens]);

  const check = useMemo<HumanCheck | null>(
    () =>
      tokens && {
        token: () => {
          if (loadsAgain(tokens, page.current)) {
            page.current = FRESH_PAGE;
            setLife((n) => n + 1);
          }
          let cancel!: () => void;
          const cancelled = new Promise<never>((_, reject) => {
            cancel = () => reject(new CheckCancelled());
          });
          cancels.current.add(cancel);
          setWaiting((n) => n + 1);
          return Promise.race([tokens.token(), cancelled]).finally(() => {
            cancels.current.delete(cancel);
            setWaiting((n) => n - 1);
          });
        },
        reset: () => {
          tokens.reset();
          web.current?.injectJavaScript("window.resetCheck?.(); true;");
        },
      },
    [tokens],
  );

  // Only while a call waits on Cloudflare's click: a page that asks before anyone presses stays out of the way.
  const open = asking && waiting > 0;
  const { narrow, ...widget } = widgetBox(width);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only while the sheet is open
  useEffect(() => {
    if (!open) return;
    Keyboard.dismiss();
    // Android's back is its sheet's own (`AndroidCheckSheet`): the sheet goes down first, then the call ends.
    if (ANDROID) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      stop();
      return true;
    });
    return () => back.remove();
  }, [open]);

  if (!url || !tokens) return { check, view: null };
  const fail = () => settle(checkEvent(tokens, page.current, { type: "error" }));
  const reload = () => {
    settle(FRESH_PAGE);
    setLife((n) => n + 1);
  };
  const turnstile = (
    <WebView
      // A new WebView per page: a message still on its way from the last one never reaches these tokens.
      key={`${url}#${life}`}
      ref={web}
      source={{ uri: url }}
      originWhitelist={humanCheckOrigins(server)}
      onShouldStartLoadWithRequest={(request) => humanCheckStays(server, request.url)}
      onMessage={(e) => {
        const event = humanCheckEvent(server, e.nativeEvent);
        if (event) settle(checkEvent(tokens, page.current, event));
      }}
      onError={fail}
      onHttpError={fail}
      onContentProcessDidTerminate={reload}
      onRenderProcessGone={reload}
      javaScriptEnabled
      domStorageEnabled
      thirdPartyCookiesEnabled
      sharedCookiesEnabled
      scrollEnabled={false}
      // Android: the page's own width and scale, never zoomed, and its words at the page's size whatever the
      // phone's font size (the widget's box is a fixed 65 px).
      scalesPageToFit={false}
      setBuiltInZoomControls={false}
      textZoom={100}
      style={styles.web}
      containerStyle={[styles.widget, widget, open && narrow && styles.edgeToEdge]}
    />
  );
  if (ANDROID) {
    return {
      check,
      view: (
        <AndroidCheckSheet open={open} onCancel={stop}>
          {turnstile}
        </AndroidCheckSheet>
      ),
    };
  }
  // One tree whether hidden or open, so the WebView and the challenge in it stay the same: only styles change.
  const view = (
    <View
      style={open ? StyleSheet.absoluteFill : styles.hidden}
      pointerEvents={open ? "auto" : "none"}
      accessibilityViewIsModal={open}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
    >
      {open ? (
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={stop}
          accessibilityLabel={t("mobile.common.cancel")}
        />
      ) : null}
      <View
        style={
          open
            ? [styles.sheet, { bottom: insets.bottom + 8, backgroundColor: colors.bg, boxShadow: shadows.e3 }]
            : styles.pixel
        }
      >
        {open ? (
          <Text variant="title" accessibilityRole="header" style={CENTER}>
            {t("mobile.humanCheck.title")}
          </Text>
        ) : null}
        {turnstile}
        {open ? <Button variant="secondary" wide label={t("mobile.common.cancel")} onPress={stop} /> : null}
      </View>
    </View>
  );
  return { check, view };
}

/**
 * Android's sheet comes up from the bottom and goes back down on Material's sheet motion (SheetDefaults'
 * BottomSheetAnimationSpec: 300 ms, fast out and slow in), and a drag down lets go of it past 56 or on a flick faster
 * than 125 a second (its positional and velocity thresholds).
 */
const SLIDE = { duration: 300, easing: Easing.bezier(0.4, 0, 0.2, 1) };
const LET_GO = 56;
const FLING = 125;
/** The screen behind it, Material's scrim: black at 32% in both themes. */
const SCRIM = withAlpha("#000000", ANDROID_SHEET.scrim);

/**
 * The check's sheet on Android, Material 3's modal bottom sheet, as the app's sheets are there (`ANDROID_SHEET`):
 * attached to the bottom edge with 28 at its top corners, on the sheet's color, raised 1, its drag handle at the top,
 * the screen behind it dimmed. It rises from the bottom when it opens; a drag down, the scrim, back or Cancel takes it
 * down before the waiting call is called off (`onCancel`). The page's own end (a token, a broken page) closes it at
 * once. One tree whether hidden or open, so the WebView in it and its challenge stay the same: only styles change.
 */
function AndroidCheckSheet({ open, onCancel, children }: { open: boolean; onCancel: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const { colors, scheme, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  const inside = useMemo(() => sheetColors(colors, scheme), [colors, scheme]);
  // How far down it is (0: up), whether it is drawn, how dim the screen behind it is, and how tall it was when it
  // last showed. Hidden, it is the one-pixel view where it always is: not moved, and see-through as its parent is.
  const y = useSharedValue(0);
  const shown = useSharedValue(0);
  const dim = useSharedValue(0);
  const tall = useSharedValue(0);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  // Taken down once: the drag, the scrim, back and Cancel may each ask for it; on its way down a finger no longer
  // moves it.
  const lowering = useRef(false);
  const going = useSharedValue(0);

  const cancel = useCallback(() => cancelRef.current(), []);
  const lower = useCallback(() => {
    if (lowering.current) return;
    lowering.current = true;
    going.set(1);
    if (reducedMotion) {
      cancel();
      return;
    }
    dim.set(withTiming(0, SLIDE));
    y.set(
      withTiming(tall.get() || screen, SLIDE, (done) => {
        if (done) scheduleOnRN(cancel);
      }),
    );
  }, [cancel, dim, going, reducedMotion, screen, tall, y]);

  // Open, it comes up from below the edge (as tall as it was, or the screen's height the first time) as the screen
  // behind it dims; drawn only from below the edge, so it never shows a frame in place first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each time it opens or closes
  useEffect(() => {
    if (!open) {
      shown.set(0);
      y.set(0);
      dim.set(0);
      return;
    }
    lowering.current = false;
    going.set(0);
    if (reducedMotion) {
      y.set(0);
      dim.set(1);
    } else {
      y.set(tall.get() || screen);
      y.set(withTiming(0, SLIDE));
      dim.set(withTiming(1, SLIDE));
    }
    shown.set(1);
  }, [open]);

  // Back takes the sheet down, as the system's sheets go.
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      lower();
      return true;
    });
    return () => back.remove();
  }, [open, lower]);

  // A drag down moves it from where the drag took it (never above the top); let go, a flick decides by its way and a
  // slow let-go by how far it went.
  const from = useSharedValue(0);
  const drag = useMemo(
    () =>
      Gesture.Pan()
        .enabled(open)
        // Down only: up, the sheet is already as high as it goes.
        .activeOffsetY(10)
        .onStart((e) => {
          from.set(y.get() - e.translationY);
        })
        .onUpdate((e) => {
          if (going.get()) return;
          y.set(Math.max(0, from.get() + e.translationY));
        })
        .onEnd((e) => {
          if (going.get()) return;
          const down = Math.abs(e.velocityY) > FLING ? e.velocityY > 0 : e.translationY > LET_GO;
          if (down) scheduleOnRN(lower);
          else y.set(withTiming(0, SLIDE));
        }),
    [from, going, open, lower, y],
  );
  const slide = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: y.get() }] }));
  const dimmed = useAnimatedStyle(() => ({ opacity: dim.get() }));

  return (
    <View
      style={open ? StyleSheet.absoluteFill : styles.hidden}
      pointerEvents={open ? "auto" : "none"}
      accessibilityViewIsModal={open}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
    >
      {open ? (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: SCRIM }, dimmed]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={lower} accessibilityLabel={t("mobile.common.cancel")} />
        </Animated.View>
      ) : null}
      <GestureDetector gesture={drag}>
        <Animated.View
          onLayout={(e) => {
            if (!open) return;
            const height = e.nativeEvent.layout.height;
            const first = tall.get() === 0;
            tall.set(height);
            // Its height is known only once it has opened the first time: it rises from just under the edge from here.
            if (first && !reducedMotion && !lowering.current) {
              y.set(height);
              y.set(withTiming(0, SLIDE));
            }
          }}
          style={[
            open
              ? [
                  styles.androidSheet,
                  {
                    paddingBottom: insets.bottom + ANDROID_BOTTOM,
                    backgroundColor: inside.grouped,
                  },
                ]
              : styles.pixel,
            slide,
          ]}
        >
          {open ? (
            // Its drag handle, named and acted on for screen readers as the app's other sheets' (its action: close).
            <View
              accessible
              accessibilityLabel={t("mobile.a11y.grabber")}
              accessibilityActions={ACTIVATE}
              onAccessibilityAction={(e: AccessibilityActionEvent) => {
                if (e.nativeEvent.actionName === "activate") lower();
              }}
              style={[styles.handle, { backgroundColor: inside.muted }]}
            />
          ) : null}
          {open ? (
            <Text variant="title" accessibilityRole="header">
              {t("mobile.humanCheck.title")}
            </Text>
          ) : null}
          {children}
          {open ? <Button variant="secondary" wide label={t("mobile.common.cancel")} onPress={lower} /> : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const ACTIVATE = [{ name: "activate" as const }];
/** Its content's end over the system's navigation: every sheet's body's 24 (`useSheetBody`). */
const ANDROID_BOTTOM = 24;

const styles = StyleSheet.create({
  // One invisible pixel in the window, so the page runs the challenge while the person types.
  hidden: { position: "absolute", left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: "hidden" },
  pixel: { flex: 0, width: 1, height: 1 },
  sheet: {
    position: "absolute",
    left: SHEET_INSET,
    right: SHEET_INSET,
    borderRadius: 34,
    padding: SHEET_PADDING,
    gap: 14,
  },
  // Android: attached to the bottom edge, the content under the handle's band and as far from the screen's sides as
  // the floating sheet keeps it, so the widget's box is the same.
  androidSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: ANDROID_SHEET.corner,
    borderTopRightRadius: ANDROID_SHEET.corner,
    elevation: ANDROID_SHEET.elevation,
    paddingTop: SHEET_TOP,
    paddingHorizontal: SHEET_INSET + SHEET_PADDING,
    gap: 14,
  },
  // The handle, 32 × 4 and round, 22 under the sheet's top, over its band.
  handle: {
    position: "absolute",
    top: ANDROID_SHEET.handle.space,
    alignSelf: "center",
    width: ANDROID_SHEET.handle.width,
    height: ANDROID_SHEET.handle.height,
    borderRadius: ANDROID_SHEET.handle.height / 2,
  },
  widget: { flex: 0 },
  edgeToEdge: { marginHorizontal: -SHEET_PADDING },
  web: { backgroundColor: "transparent" },
});
