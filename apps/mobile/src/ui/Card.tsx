import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import { Platform, type StyleProp, View, type ViewStyle } from "react-native";
import { Row, type RowProps } from "./Row";
import { useTheme } from "./theme";

const ANDROID = Platform.OS === "android";

/**
 * Android's card, Material 3's outlined one (OutlinedCardTokens): the surface's own color inside a 1dp line in the
 * divider's color, 12 at the corners, no shadow.
 */
const OUTLINED = { radius: 12, line: 1 } as const;

export interface CardProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The neutral raised surface (radius 20, elevation e1 and the lit top edge). Rows placed directly inside
 * get a divider between them, inset after the leading avatar. On Android Material 3's outlined card instead.
 */
export function Card({ children, style }: CardProps) {
  const { colors, shadows } = useTheme();
  let index = 0;
  const content = Children.map(children, (child) => {
    if (isValidElement<RowProps>(child) && child.type === Row) {
      const divided = index > 0;
      index++;
      return divided ? cloneElement(child, { divider: child.props.divider ?? true }) : child;
    }
    return child;
  });
  if (ANDROID)
    return (
      <View
        style={[
          {
            borderRadius: OUTLINED.radius,
            borderWidth: OUTLINED.line,
            borderColor: colors.separator,
            backgroundColor: colors.bg,
          },
          style,
        ]}
      >
        {/* Inside the line: its corners a line's width tighter, so the content's edge follows the line's inner edge. */}
        <View style={{ borderRadius: OUTLINED.radius - OUTLINED.line, overflow: "hidden" }}>{content}</View>
      </View>
    );
  return (
    <View
      style={[{ borderRadius: 20, backgroundColor: colors.raised, boxShadow: `${shadows.e1}, ${shadows.top}` }, style]}
    >
      <View style={{ borderRadius: 20, overflow: "hidden" }}>{content}</View>
    </View>
  );
}
