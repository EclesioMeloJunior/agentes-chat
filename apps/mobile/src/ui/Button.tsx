import type { ReactNode } from "react";
import { ActivityIndicator, Text as RNText, StyleSheet, type TextStyle, View } from "react-native";
import type { IconName } from "./Icon";
import { PressScale } from "./PressScale";
import { type AppColors, withAlpha } from "./palette";
import { controlRadius } from "./radius";
import { TOUCH } from "./rhythm";
import { os, systemText } from "./Text";
import { type Theme, useTheme } from "./theme";
import { CHROME_MAX_SCALE, type OS, type TypeStyle, type Weight, weights } from "./type-scale";

const ANDROID = os === "android";

/** `text`: the ghost's words with no side padding, so they start where the text above does (under a message). */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "text";

export interface ButtonProps {
  variant: ButtonVariant;
  size?: ButtonSize;
  /**
   * Kept for callers, never drawn: a button is its words (the design language has no icons inside buttons; a brand's
   * mark, which is a name and not a picture, goes in `leading`).
   */
  icon?: IconName;
  /** Drawn before the label instead of an icon (a brand's mark), given the label's color. */
  leading?: (color: string) => ReactNode;
  label: string;
  onPress: () => void;
  /** Full width. */
  wide?: boolean;
  disabled?: boolean;
  /**
   * Working on it: a spinner over its words, which stay laid out unseen so the button keeps its size, and it can't be
   * pressed again meanwhile.
   */
  loading?: boolean;
  /** What a screen reader hears after the label: the state the label is too short to say. */
  hint?: string;
  /** The label wraps instead of being cut: it carries a name the server sets, of any length. */
  wrap?: boolean;
  /** A destructive action said as words (`text`): in the danger color, as the system's destructive buttons. */
  danger?: boolean;
}

/** A button's size: its height, corner, side padding and its words' style, weight and (Android) tracking. */
export interface ButtonMetrics {
  height: number;
  radius: number;
  padding: number;
  text: TypeStyle;
  weight: Weight;
  /** Material's letter spacing for the label (sp); none on iOS, which spaces the system font itself. */
  tracking?: number;
}

export type ButtonSize = "md" | "card" | "sm" | "bar";

/**
 * In a card or a row: 34 tall, its target grown to 44 past it (`slopOf`), sized for a finger rather than a pointer.
 * Every button's corner is 30% of its height (`controlRadius`), as the web's.
 */
const SMALL: ButtonMetrics = {
  height: 34,
  radius: controlRadius(34),
  padding: 14,
  text: "subhead",
  weight: weights.semibold,
};

/**
 * Android: Material 3's common button sizes, with the house corner. Small (ButtonSmallTokens) is 40 tall with 16 at its sides and
 * Label Large words (14/20, 500, +0.1), its target grown to 48 past it; medium (ButtonMediumTokens), the wide and
 * docked one, is 56 tall with 24 at its sides and Title Medium words (16/24, 500, +0.15).
 */
const ANDROID_SMALL: ButtonMetrics = {
  height: 40,
  radius: controlRadius(40),
  padding: 16,
  text: "subhead",
  weight: weights.medium,
  tracking: 0.1,
};

const SIZES: Record<OS, Record<ButtonSize, ButtonMetrics>> = {
  ios: {
    md: { height: 50, radius: controlRadius(50), padding: 22, text: "headline", weight: weights.semibold },
    // A request's footer in the conversation: the in-card small button, so the card stays a message.
    card: SMALL,
    sm: SMALL,
    // A word in a screen's top bar (Salvar, Concluir).
    bar: SMALL,
  },
  android: {
    md: {
      height: 56,
      radius: controlRadius(56),
      padding: 24,
      text: "headline",
      weight: weights.medium,
      tracking: 0.15,
    },
    card: ANDROID_SMALL,
    sm: ANDROID_SMALL,
    // Material's bar button is its small one (filled buttons are allowed in its top app bars).
    bar: ANDROID_SMALL,
  },
};

/** The running system's sizes. */
export const BUTTON_SIZES = SIZES[os];

/** A button shorter than a finger's target grows it above and below, never sideways: two 8 apart never share one. */
export function slopOf(height: number) {
  const grow = (TOUCH - height) / 2;
  return grow > 0 ? { top: grow, bottom: grow } : undefined;
}

/** A button's words in its size's type: iOS's semibold; Material's label weight and tracking on Android. */
export function buttonLabel(s: ButtonMetrics): TextStyle {
  const style = systemText(s.text, s.weight);
  return s.tracking === undefined ? style : { ...style, letterSpacing: s.tracking };
}

/**
 * Primary's look: the ink, solid, with the page's color for its words (no gradient, edge lines or shadow: a phone's
 * button is a fill a finger presses). A gradient pair of the same ink for what draws it as one (`HoldButton`).
 */
export function primaryLook(theme: Pick<Theme, "colors">) {
  const { ink, bg } = theme.colors;
  return {
    gradient: [ink, ink] as const,
    shadow: "none",
    highlight: "transparent",
    lowlight: "transparent",
    text: bg,
  };
}

/**
 * A disabled button on Android, Material 3's: its fill the ink at 10% (DisabledContainerOpacity) and its words the ink
 * at 38% (DisabledLabelTextOpacity), whatever its variant. iOS dims the whole button instead.
 */
export function disabledLook(colors: Pick<AppColors, "ink">) {
  return { fill: withAlpha(colors.ink, 0.1), text: withAlpha(colors.ink, 0.38) };
}

/** The ripple's strength, the theme's own (`colors.ripple` is the ink at it), for words in another color. */
const RIPPLE_ALPHA = 0.2;

/**
 * Material's text button pads its words 12 at each side (TextButtonContentPadding), so its ripple doesn't hug them;
 * the same 12 pulled back outside keeps the words where the text above starts.
 */
const TEXT_PAD = 12;

/**
 * The kit's button, touch first: 50 tall wide or in a form, 34 in a row, its corner 30% of its height, that gives under the finger with a light
 * haptic. Primary is the ink, solid; secondary a tonal fill (`tonal`); ghost and text the ink's words with no fill. On
 * Android it is Material 3's (`BUTTON_SIZES`): it keeps its size and ripples in its words' color, with no haptic, and
 * disabled it takes Material's colors (`disabledLook`) rather than fading.
 */
export function Button({
  variant,
  size = "md",
  leading,
  label,
  onPress,
  wide = false,
  disabled = false,
  loading = false,
  hint,
  wrap = false,
  danger = false,
}: ButtonProps) {
  const theme = useTheme();
  const { colors } = theme;
  const s = BUTTON_SIZES[size];
  const primary = variant === "primary";
  const look = primaryLook(theme);
  const off = ANDROID && disabled ? disabledLook(colors) : null;
  const textColor = off ? off.text : primary ? look.text : danger ? colors.danger : colors.ink;
  const fill = primary ? colors.ink : variant === "secondary" ? colors.tonal : null;
  // `text`'s words start where the text above does: no side room on iOS; Material's, pulled back outside, on Android.
  const pullBack = ANDROID && variant === "text";
  const sides = variant === "text" ? (pullBack ? TEXT_PAD : 0) : s.padding;
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled || loading}
      sink
      fill={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(hint ? { accessibilityHint: hint } : {})}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      hitSlop={slopOf(s.height)}
      ripple={{ color: textColor === colors.ink ? colors.ripple : withAlpha(textColor, RIPPLE_ALPHA) }}
      style={[
        {
          borderRadius: s.radius,
          alignSelf: wide ? "stretch" : "flex-start",
          opacity: disabled && !ANDROID ? 0.5 : 1,
        },
        pullBack ? { marginHorizontal: -TEXT_PAD } : null,
      ]}
    >
      <View
        style={[
          styles.face,
          { minHeight: s.height, borderRadius: s.radius, paddingHorizontal: sides },
          fill ? { backgroundColor: off ? off.fill : fill } : null,
        ]}
      >
        {leading ? leading(loading ? "transparent" : textColor) : null}
        <RNText
          numberOfLines={wrap ? 0 : 1}
          maxFontSizeMultiplier={CHROME_MAX_SCALE}
          style={[buttonLabel(s), { color: loading ? "transparent" : textColor }, wrap ? styles.wrap : null]}
        >
          {label}
        </RNText>
        {loading ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.spinner]}>
            <ActivityIndicator size="small" color={textColor} />
          </View>
        ) : null}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  // Sized by its content and the minimum height, never grown: a growing face inside the press's growing
  // Pressable fills whatever height Yoga offers when it measures to fit, so a button beside a row's text
  // stood as tall as the screen.
  face: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    overflow: "hidden",
  },
  wrap: { flexShrink: 1, textAlign: "center", paddingVertical: 8 },
  spinner: { alignItems: "center", justifyContent: "center" },
});
