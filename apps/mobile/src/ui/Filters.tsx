import { type ReactNode, useEffect, useRef } from "react";
import { Platform, Pressable, Text as RNText, ScrollView, type ScrollViewInstance, View } from "react-native";
import { Count } from "./Count";
import { haptics } from "./haptics";
import { Icon } from "./Icon";
import type { IconName } from "./icons.data";
import { SCREEN_X, TOOL_H, TOUCH } from "./rhythm";
import { rippleOf } from "./ripple";
import { systemText } from "./Text";
import { useTheme } from "./theme";
import { CHROME_MAX_SCALE, weights } from "./type-scale";

/** How much of the pill before stays in sight when the row follows the selected one. */
const PEEK = 40;

const ANDROID = Platform.OS === "android";

/**
 * How far a pill's target reaches above and below it: iOS's 44, Material's 48 on Android (its filter chip is 32 tall,
 * FilterChipTokens, like the pill).
 */
const SLOP = ((ANDROID ? 48 : TOUCH) - TOOL_H) / 2;

/**
 * Android's chip (Material 3's filter chip, FilterChipTokens): 8 corners, a 1dp outline while off, 16 at its sides
 * (8 before the 18dp check of a chosen one), its words in LabelLarge (14/20, medium, 0.1 of tracking). The outline sits
 * inside the chip's 32 here, so the sides are counted from its outer edge.
 */
const CHIP = { radius: 8, outline: 1, side: 16, checkSide: 8, check: 18, gap: 8 } as const;
const LABEL_LARGE = { ...systemText("subhead", weights.medium), letterSpacing: 0.1 };

export interface FilterItem {
  key: string;
  /** Words, or text of its own sizes inside the label's (Segmented only: Tamanho do texto's growing A's). */
  label: ReactNode;
  count?: number;
  /** A small icon before the label (Segmented only). */
  icon?: IconName;
  /** What a screen reader says where the label doesn't say it in words (Segmented only). */
  accessibilityLabel?: string;
  /** Can't be chosen here; the screen says why beside it (Segmented only). */
  disabled?: boolean;
}

export interface FiltersProps {
  items: FilterItem[];
  value: string;
  onChange: (key: string) => void;
}

/**
 * Horizontal pills over a list; the selected one is ink, and the row follows it when it changes from outside. On
 * Android they are Material's filter chips: outlined, the chosen one in the tonal fill with a check.
 */
export function Filters({ items, value, onChange }: FiltersProps) {
  const { colors } = useTheme();
  const row = useRef<ScrollViewInstance>(null);
  const lefts = useRef(new Map<string, number>());
  useEffect(() => {
    const left = lefts.current.get(value);
    if (left !== undefined) row.current?.scrollTo({ x: Math.max(0, left - PEEK), animated: true });
  }, [value]);
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      // A ScrollView grows and shrinks by default: in a screen's column beside another one, the chips took half the
      // height, and under a list that fills the rest (the tasks board) they were squeezed and cut at the bottom.
      // A touch never reaches past its scroll view, so the row takes in the pills' whole target above and below
      // (`SLOP`) and gives it back in its margins: it sits and spaces the screen as the 32 pills with 4 under them.
      style={{ flexGrow: 0, flexShrink: 0, marginTop: -SLOP, marginBottom: 4 - SLOP }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: SCREEN_X, paddingVertical: SLOP }}
    >
      {items.map((item) => {
        const on = item.key === value;
        const pick = () => onChange(item.key);
        if (ANDROID) {
          const ink = on ? colors.ink : colors.muted;
          return (
            // The clip carries the chip's corners (a ripple fills its view's box) and the slop, so the touch reaches in.
            <View
              key={item.key}
              hitSlop={{ top: SLOP, bottom: SLOP }}
              onLayout={(e) => lefts.current.set(item.key, e.nativeEvent.layout.x)}
              style={{ borderRadius: CHIP.radius, overflow: "hidden" }}
            >
              <Pressable
                onPress={pick}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                hitSlop={{ top: SLOP, bottom: SLOP }}
                android_ripple={rippleOf(colors.ripple)}
                style={{
                  minHeight: TOOL_H,
                  paddingLeft: (on ? CHIP.checkSide : CHIP.side) - CHIP.outline,
                  paddingRight: CHIP.side - CHIP.outline,
                  borderRadius: CHIP.radius,
                  borderWidth: CHIP.outline,
                  // Off: the separator's outline (Material's outline variant) on nothing; on: the tonal fill.
                  borderColor: on ? "transparent" : colors.separator,
                  backgroundColor: on ? colors.tonal : "transparent",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: CHIP.gap,
                }}
              >
                {on ? <Icon name="check" size={CHIP.check} color={colors.ink} /> : null}
                <RNText maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[LABEL_LARGE, { color: ink }]}>
                  {item.label}
                </RNText>
                {item.count !== undefined ? (
                  <Count value={item.count} size={14} weight={weights.medium} color={ink} />
                ) : null}
              </Pressable>
            </View>
          );
        }
        const color = on ? colors.bg : colors.muted;
        return (
          <Pressable
            key={item.key}
            onLayout={(e) => lefts.current.set(item.key, e.nativeEvent.layout.x)}
            onPress={() => {
              if (!on) haptics.selection();
              pick();
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            // The slop makes the pill's target the 44 a finger needs without spacing the row out.
            hitSlop={{ top: SLOP, bottom: SLOP }}
            style={({ pressed }) => (pressed && !on ? { opacity: 0.6 } : null)}
          >
            <View
              style={{
                minHeight: TOOL_H,
                paddingHorizontal: 14,
                borderRadius: 999,
                // Off, the search field's fill: `sunken` is darker than the dark page, and the pill vanished.
                backgroundColor: on ? colors.ink : colors.plate,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <RNText
                maxFontSizeMultiplier={CHROME_MAX_SCALE}
                style={[systemText("subhead", weights.semibold), { color }]}
              >
                {item.label}
              </RNText>
              {item.count !== undefined ? <Count value={item.count} size={15} color={color} /> : null}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
