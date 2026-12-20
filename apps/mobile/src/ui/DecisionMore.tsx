import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import { BUTTON_SIZES, slopOf } from "./Button";
import { DecisionKeys } from "./Decision";
import { Icon } from "./Icon";
import { PressScale } from "./PressScale";
import { disabledButton } from "./palette";
import { useTheme } from "./theme";

/** The ⋯'s glyph: the size an icon takes beside a decision's words. */
const GLYPH = 20;

/**
 * The ⋯ of a request's decision (ADR 0273, addendum of 2026-12-16): a key of the card, as wide as the decision is tall,
 * before the other choice in its half (`DecisionRow`'s `more`), on what the other keys stand on (`DecisionKeys`, the
 * system's tonal fill away from a card). What it opens is the caller's: on an approval, "Aprovar sempre" and "Mudar
 * quando perguntar".
 */
export function DecisionMore({
  label,
  onPress,
  disabled = false,
}: {
  /** For screen readers: the key shows no words. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const keys = useContext(DecisionKeys);
  const s = BUTTON_SIZES.ask;
  const off = disabledButton(colors, disabled);
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      sink
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={slopOf(s.height)}
      ripple={{ color: colors.ripple }}
      style={[
        { width: s.height, height: s.height, borderRadius: s.radius },
        // Its lift, outside its face, as the other keys'.
        keys?.lift && !off ? { boxShadow: keys.lift } : null,
      ]}
    >
      <View
        style={[
          styles.face,
          { borderRadius: s.radius, backgroundColor: off ? off.fill : (keys?.fill ?? colors.tonal) },
        ]}
      >
        <Icon name="more" size={GLYPH} color={off ? off.text : colors.ink} />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  face: { flexGrow: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
