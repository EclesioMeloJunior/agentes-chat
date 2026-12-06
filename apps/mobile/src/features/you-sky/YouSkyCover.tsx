import { useIsFocused, useLocalSearchParams } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { drawingFps, useDrawingClock } from "@/sky/clock";
import { useWorkspaceTones } from "@/sky/Sky";
import { motion, useTheme } from "@/ui/theme";
import { useTransitionDone } from "@/ui/transition";
import { COVER_FADE_MS, COVER_MAX_MS, isFromSky, LIFT_MS, PAST_EDGE, PUSH_FADE_MS, SWIPE_TO_YOU } from "./logic";
import { SkyCanvas, type SkyUniforms, skyBase, youSkyEffect } from "./SkyCanvas";

const LIFT = { duration: LIFT_MS, easing: motion.easeInOut };
const FADE = { duration: COVER_FADE_MS, easing: motion.easeOut };

/**
 * The You screen opened by the swipe's sky (ADR 0035, addendum of 2026-12-05) starts under the very sky that covered
 * Chats (the push between them a crossfade of two equal skies), and once that crossfade is over (`PUSH_FADE_MS` after
 * the page mounts, or the stack's end of the push if it comes first) that sky lifts into You's own band, cell for cell,
 * then fades over what it drew: nothing changes as it goes. `band`: where You's band ends (from the page's top);
 * `room`: how far its box reaches above the page (`PULL_ROOM`).
 *
 * Only when the route says so (`isFromSky`, read once: the stack drops it once the page is up), never with reduced
 * motion (You just fades in) or the switch off. It never stays: it goes when the lift ends, when the page leaves the
 * front or the app the screen, and after `COVER_MAX_MS` whatever happened.
 */
export function YouSkyCover({ band, room }: { band: number; room: number }) {
  const params = useLocalSearchParams();
  const { reducedMotion } = useTheme();
  const [on] = useState(() => SWIPE_TO_YOU && !reducedMotion && isFromSky(params) && youSkyEffect() !== null);
  return on ? <Cover band={band} room={room} /> : null;
}

function Cover({ band, room }: { band: number; room: number }) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const ended = useTransitionDone();
  const [crossed, setCrossed] = useState(false);
  const sky = useWorkspaceTones();
  const screen = useWindowDimensions();
  const ref = useRef<ComponentRef<typeof View>>(null);
  // The page fills the window until it says otherwise: the cover is whole from its first frame.
  const [box, setBox] = useState({ x: 0, y: 0, width: screen.width, height: screen.height });
  const [gone, setGone] = useState(false);
  const morph = useSharedValue(0);
  const fade = useSharedValue(1);
  // You's band moves with time (its clouds or stars): the cover keeps the same time, so it lands on the same cells.
  const clock = useDrawingClock(!gone, drawingFps("workspace"));

  useEffect(() => {
    const timer = setTimeout(() => setGone(true), COVER_MAX_MS);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") setGone(true);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (!focused) setGone(true);
  }, [focused]);
  // The stack tells the push's end a beat after it is seen: the lift goes by the crossfade's own length instead.
  useEffect(() => {
    const timer = setTimeout(() => setCrossed(true), PUSH_FADE_MS);
    return () => clearTimeout(timer);
  }, []);
  const lift = ended || crossed;
  // The crossfade is over: the sky lifts into the band, then the cover fades over the band it became.
  useEffect(() => {
    if (!lift) return;
    morph.value = withTiming(1, LIFT, (lifted) => {
      "worklet";
      if (!lifted) return;
      fade.value = withTiming(0, FADE, (faded) => {
        "worklet";
        if (faded) scheduleOnRN(setGone, true);
      });
    });
  }, [lift, morph, fade]);

  const onLayout = useCallback(() => {
    ref.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) setBox({ x, y, width, height });
    });
  }, []);
  const tonesKey = sky.tones.join("|");
  const fixed = useMemo(
    () => ({
      ...skyBase(
        { hour: sky.hour, top: sky.top, tones: tonesKey.split("|") },
        box.width,
        box.height,
        [box.x, box.y],
        colors.grouped,
      ),
      reach: box.width + PAST_EDGE,
      dens: 1,
      headH: band + room,
      room,
    }),
    [sky.hour, sky.top, tonesKey, box.width, box.height, box.x, box.y, colors.grouped, band, room],
  );
  // The foot rises from below the screen to the band's bottom as the cells inside it turn into the band's own.
  const low = box.height + 60;
  const uniforms = useDerivedValue<SkyUniforms>(() => ({
    ...fixed,
    t: clock.value / 1000,
    morph: morph.value,
    foot: low + (band - low) * morph.value,
  }));
  const fading = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (gone) return null;
  return (
    <View
      ref={ref}
      onLayout={onLayout}
      collapsable={false}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={fading}>
        <SkyCanvas width={box.width} height={box.height} uniforms={uniforms} />
      </Animated.View>
    </View>
  );
}
