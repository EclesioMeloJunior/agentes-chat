import { useIsFocused } from "expo-router";
import { useContext, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import Animated, {
  type AnimatedRef,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedReaction,
  useScrollOffset,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Icon, type IconName } from "./Icon";
import { TabFoot } from "./LargeTitleScreen";
import { withAlpha } from "./palette";
import { rippleOf } from "./ripple";
import { systemText } from "./Text";
import { useToastAnchor } from "./Toast";
import { useTheme } from "./theme";
import { BAR_TITLE_TO } from "./title-snap";
import { CHROME_MAX_SCALE, weights } from "./type-scale";

/** Material 3's FAB (FabBaselineTokens): a 56 square with CornerLarge's 16 corners and a 24 glyph. */
export const FAB_SIZE = 56;
const CORNER = 16;
const GLYPH = 24;
/** Scaffold's FabSpacing: 16 from the screen's end, and 16 over what stands at its foot (the work strip, the bar). */
export const FAB_MARGIN = 16;
/** The room a list keeps at its end under a FAB: the button with its 16 under and over it, so the last row scrolls clear. */
export const FAB_ROOM = FAB_MARGIN + FAB_SIZE + FAB_MARGIN;
/** The tab roots stand over Material's navigation bar: 80 over the system's navigation inset. */
const NAVIGATION_BAR = 80;
/** Level3 (FabPrimaryContainerTokens), resting and pressed; a disabled FAB lies flat (MDC's m3_fab_disabled_elevation). */
const ELEVATION = 6;
/**
 * The extended FAB with its icon (FloatingActionButton.kt, MDC's m3_extended_fab_* paddings): 16 before the glyph, 12
 * between it and the label, 20 after the label, at least 80 wide. Folded, the glyph alone in the 56 square (16 each side).
 */
const EXTENDED = { start: 16, gap: 12, end: 20, minWidth: 80 } as const;
/** A disabled FAB (MDC's m3_fab_efab color selectors): the ink at 12% under, at 38% for the glyph and the label. */
const DISABLED_FILL = 0.12;
const DISABLED_INK = 0.38;
/** The state layer in the FAB's own content color, at the theme ripple's strength (`ripple`: 20%, drawn at about half). */
const RIPPLE_ALPHA = 0.2;

/** A spring of Material's standard motion scheme (StandardMotionTokens) in Reanimated's terms: damping = ratio·2√stiffness. */
const springOf = (ratio: number, stiffness: number) => ({ stiffness, damping: ratio * 2 * Math.sqrt(stiffness) });
/** DefaultSpatial (0.9, 700): the button's width as its label folds or opens, and its rise with the work strip. */
const SPATIAL = springOf(0.9, 700);
/** DefaultEffects (1, 1600) as the label comes in; FastEffects (1, 3800) as it goes (the extended FAB's own pair). */
const EFFECTS_IN = springOf(1, 1600);
const EFFECTS_OUT = springOf(1, 3800);
const RESIZE = LinearTransition.springify().stiffness(SPATIAL.stiffness).damping(SPATIAL.damping).mass(1);
const LABEL_IN = FadeIn.springify().stiffness(EFFECTS_IN.stiffness).damping(EFFECTS_IN.damping).mass(1);
const LABEL_OUT = FadeOut.springify().stiffness(EFFECTS_OUT.stiffness).damping(EFFECTS_OUT.damping).mass(1);

/** The label: LabelLarge (14/20, medium, 0.1 tracking), as every Material 3 button's. */
const LABEL = { ...systemText("subhead", weights.medium), letterSpacing: 0.1 };

export interface FabProps {
  /** What it does, drawn: Material's `add` (`plus`) for creating. */
  icon: IconName;
  /** What it does in words: beside the glyph when `extended`, and what a screen reader hears either way. */
  label: string;
  onPress: () => void;
  /** The extended FAB: the glyph and its label, for a screen whose one main action needs its word (Conversas' "Novo"). */
  extended?: boolean;
  /**
   * The list it stands over: the extended FAB folds to its glyph once the list's head (the large title) has scrolled
   * away, and opens again back at the top, as Material's own extended FAB over a list.
   */
  scroll?: AnimatedRef<Animated.ScrollView> | undefined;
  /** While what it starts is under way: Material's disabled FAB, flat and faint, taking no press. */
  disabled?: boolean | undefined;
}

/**
 * Android's floating action button (Material 3): a tab root's main action to create, a 56 square of the ink with
 * rounded corners and its glyph in the page's color, floating over the list 16 from the screen's end and 16 over its
 * foot: the navigation bar, or the work strip over it (`TabFoot`), rising with the strip as it comes and going back
 * down as it leaves. It presses with Material's ripple and no haptic. A tab root on Android lays out above its
 * navigation bar, so the FAB adds no room of its own for it; its list keeps `FAB_ROOM` at its end. While its screen is
 * in view the snackbar keeps over it, as Material stacks it over a FAB (a FAB set aside unmounts and takes that back).
 * iOS has none: its "+" is the bar's.
 */
export function Fab({ icon, label, onPress, extended = false, scroll, disabled = false }: FabProps) {
  const { colors, reducedMotion } = useTheme();
  const foot = useContext(TabFoot)?.height ?? 0;
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  useToastAnchor(focused ? { height: NAVIGATION_BAR + insets.bottom + foot + FAB_MARGIN + FAB_SIZE } : null);
  const open = useOpenAtTop(extended ? scroll : undefined);
  const labelled = extended && open;
  const ink = disabled ? withAlpha(colors.ink, DISABLED_INK) : colors.bg;
  return (
    <Animated.View
      layout={reducedMotion ? undefined : RESIZE}
      style={[
        styles.fab,
        {
          bottom: FAB_MARGIN + foot,
          backgroundColor: disabled ? withAlpha(colors.ink, DISABLED_FILL) : colors.ink,
          elevation: disabled ? 0 : ELEVATION,
        },
      ]}
    >
      <Pressable
        onPress={onPress}
        disabled={disabled}
        android_ripple={rippleOf(withAlpha(colors.bg, RIPPLE_ALPHA))}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        style={[styles.press, labelled ? styles.labelled : null]}
      >
        <Icon name={icon} size={GLYPH} color={ink} />
        {/* The label is simply there as the screen opens; it fades only as it folds away and comes back. */}
        <LayoutAnimationConfig skipEntering>
          {labelled ? (
            <Animated.Text
              entering={reducedMotion ? undefined : LABEL_IN}
              exiting={reducedMotion ? undefined : LABEL_OUT}
              numberOfLines={1}
              maxFontSizeMultiplier={CHROME_MAX_SCALE}
              importantForAccessibility="no"
              style={[LABEL, styles.label, { color: ink }]}
            >
              {label}
            </Animated.Text>
          ) : null}
        </LayoutAnimationConfig>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Whether an extended FAB shows its label: while the list rests at its top, until its head has scrolled away
 * (`BAR_TITLE_TO`, where the bar's own title has come in), read on the UI thread and handed over only as it crosses.
 */
function useOpenAtTop(scroll: AnimatedRef<Animated.ScrollView> | undefined): boolean {
  const offset = useScrollOffset(scroll ?? null);
  const [open, setOpen] = useState(true);
  useAnimatedReaction(
    () => offset.get() <= BAR_TITLE_TO,
    (atTop, was) => {
      if (atTop !== (was ?? true)) scheduleOnRN(setOpen, atTop);
    },
  );
  return open;
}

const styles = StyleSheet.create({
  // Its corners clip the ripple (React Native's bounded ripple is a plain rectangle) and the label as the width folds.
  fab: { position: "absolute", right: FAB_MARGIN, height: FAB_SIZE, borderRadius: CORNER, overflow: "hidden" },
  press: {
    height: FAB_SIZE,
    minWidth: FAB_SIZE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: (FAB_SIZE - GLYPH) / 2,
  },
  labelled: {
    minWidth: EXTENDED.minWidth,
    justifyContent: "flex-start",
    paddingLeft: EXTENDED.start,
    paddingRight: EXTENDED.end,
  },
  label: { marginLeft: EXTENDED.gap },
});
