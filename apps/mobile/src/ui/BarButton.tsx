import { Platform, StyleSheet } from "react-native";
import { BAR_BUTTON, barGlassTint, barSymbolInk, barSymbolOf } from "./bar-button";
import { liquidHere } from "./Glass";
import type { IconName } from "./Icon";
import { sfSymbolOf } from "./icons.sf";
import { useTheme } from "./theme";

/**
 * SwiftUI through Expo UI, for the system's own glass and symbol in a bar of ours (iOS only: Android draws Material 3's
 * icon buttons).
 */
const swift = Platform.OS === "ios" ? (require("@expo/ui/swift-ui") as typeof import("@expo/ui/swift-ui")) : null;
const mods =
  Platform.OS === "ios"
    ? (require("@expo/ui/swift-ui/modifiers") as typeof import("@expo/ui/swift-ui/modifiers"))
    : null;

/** A bar's glass on this system (`barGlassTint`): read once, the system doesn't change while the app runs. */
const GLASS_TINT = barGlassTint(Platform.OS, Platform.Version);

/** Whether the system's bar button can be drawn for `icon` here: iOS, and a symbol of the system's for it. */
export const drawsBarButton = (icon: IconName): boolean => swift !== null && sfSymbolOf(icon) !== null;

export interface BarButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

/**
 * The system's bar button where no native bar stands (a task sheet's bar, a button floating over a sheet or the sky),
 * drawn with the system's own pieces through SwiftUI, measured against a native bar's (`BAR_BUTTON`): on iOS 26 the
 * symbol at a bar's configuration (the close's xmark medium, the back's chevron semibold, both 17 at the large scale) in
 * the bar's color (the system's on glass; the bar's measured one where it differs, `barSymbolInk`), in a 44-point
 * circle of the system's interactive glass (tinted as a bar's is on iOS 26, `barGlassTint`), the whole circle answering
 * a touch, the glass's answer the press's only one (no scale of ours, no haptic: a bar button gives none). Before iOS
 * 26 a bar draws its buttons with no glass (`BAR_BEFORE_26`): the symbol alone (the close's xmark regular), in the
 * bar's tint (the theme's ink, the native bars' `headerTintColor`), its leading edge where the bar's first button
 * starts (the 44 target's), the whole target taking the touch, fading while pressed (SwiftUI's plain button), as a
 * bar's did. Said as a button, with its label.
 */
export function BarButton({ icon, label, onPress, disabled = false }: BarButtonProps) {
  const { colors, scheme } = useTheme();
  const sf = sfSymbolOf(icon);
  if (!swift || !mods || !sf) return null;
  const symbol = barSymbolOf(icon, liquidHere);
  const ink = barSymbolInk(Platform.OS, Platform.Version, scheme);
  const { accessibilityAddTraits, accessibilityLabel, accessibilityRemoveTraits, buttonStyle, contentShape } = mods;
  const { font, foregroundStyle, frame, glassEffect, imageScale, onTapGesture, opacity, shapes } = mods;
  const symbolAt = [font({ size: symbol.size, weight: symbol.weight }), imageScale(symbol.scale)];
  const target = frame({ width: BAR_BUTTON.size, height: BAR_BUTTON.size });
  return (
    <swift.Host style={styles.box} alignment="center" colorScheme={scheme}>
      {liquidHere ? (
        <swift.Image
          systemName={sf as never}
          modifiers={[
            ...symbolAt,
            ...(ink ? [foregroundStyle(ink)] : []),
            ...(disabled ? [opacity(0.35)] : []),
            target,
            contentShape(shapes.circle()),
            glassEffect({
              glass: { variant: "regular", interactive: !disabled, ...(GLASS_TINT ? { tint: GLASS_TINT } : {}) },
              shape: "circle",
            }),
            ...(disabled ? [] : [onTapGesture(onPress)]),
            accessibilityLabel(label),
            accessibilityAddTraits(["isButton"]),
            accessibilityRemoveTraits(["isImage"]),
          ]}
        />
      ) : (
        <swift.Button
          onPress={onPress}
          modifiers={[buttonStyle("plain"), mods.disabled(disabled), accessibilityLabel(label)]}
        >
          <swift.Image
            systemName={sf as never}
            modifiers={[
              ...symbolAt,
              foregroundStyle(colors.ink),
              frame({ width: BAR_BUTTON.size, height: BAR_BUTTON.size, alignment: "leading" }),
              contentShape(shapes.rectangle()),
            ]}
          />
        </swift.Button>
      )}
    </swift.Host>
  );
}

const styles = StyleSheet.create({
  box: { width: BAR_BUTTON.size, height: BAR_BUTTON.size },
});
