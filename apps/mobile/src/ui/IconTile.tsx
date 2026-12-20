import { bodyTones } from "@agenteschat/ui/agent/engine";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { Icon, type IconName } from "./Icon";
import { TILE_TINTS, type TileTint } from "./icons.sf";
import { MarkIcon } from "./MarkIcon";
import { ditherPaths, roleMarkFit } from "./role-mark";

const ANDROID = Platform.OS === "android";

/**
 * A list row's tile: the system Settings' 30 points on iOS; on Android Material 3's leading avatar, 40dp, cornered 12
 * (30% of it, as every tile).
 */
export const ROW_TILE = ANDROID ? 40 : 30;
/**
 * A face or a mark leading a list row: on Android as wide as the row's tile (Material 3's 40dp avatar), so faces and
 * tiles in one list share one column and one left edge; on iOS the size the list gives (`ios`).
 */
export const rowFace = (ios: number) => (ANDROID ? ROW_TILE : ios);
/** The icon in a row's tile on Android: a Material 3 list item's 24dp icon (the dither's own fit stops at 20). */
const ROW_GLYPH = 24;

const ON_TILE = "#ffffff";
/** The glyph's one-point shadow, as a role's mark has it (`RoleMark`): white reads on the dither's light cells too. */
const SHADOW = "rgba(0,0,0,0.22)";

/**
 * Each subject's color in the agents' own palette (`AGENT_GRADIENTS`), so a tile is a sibling of the faces beside it.
 * Red (alerts, removing) and brown (pages) have no agent color and keep their own hue, dithered the same way; "agent"
 * is `sky`, the workspace's accent when it has one.
 */
const TILE_COLORS: Record<TileTint, string> = {
  red: "#e0453a",
  orange: "amber",
  yellow: "amber",
  green: "green",
  teal: "teal",
  cyan: "#1a9bd6",
  blue: "#0a72e0",
  indigo: "indigo",
  purple: "violet",
  pink: "rose",
  brown: "#9a6b3f",
  gray: "graphite",
  agent: "sky",
};

/**
 * An icon's tile in our own look, on both platforms: the subject's color (`TILE_TINTS`, graphite where it has none,
 * red for a destructive row) in the agents' body dither, as a role's mark draws it (`RoleMark`, `ditherPaths`), cornered
 * like a face (30%), with our line icon in white over its one-point shadow. The system's symbols on flat system colors
 * read as any app's settings; this reads as ours.
 */
export function IconTile({
  icon,
  size = ROW_TILE,
  danger = false,
  mark = null,
  tint,
}: {
  icon: IconName;
  size?: number;
  danger?: boolean;
  /** Its color when the subject's isn't the icon's own (what always asks for approval: orange). */
  tint?: TileTint;
  /** A one-color brand logo's address, drawn in the symbol's box and color: `icon` while it has none or fails to load. */
  mark?: string | null;
}) {
  const color = TILE_COLORS[danger ? "red" : (tint ?? TILE_TINTS[icon] ?? "gray")];
  const { cells, icon: fitted } = roleMarkFit(size);
  const glyph = ANDROID && size === ROW_TILE ? ROW_GLYPH : fitted;
  const tones = bodyTones(color);
  const drawn = (ink: string) =>
    mark ? (
      <MarkIcon uri={mark} fallback={icon} size={glyph} color={ink} own />
    ) : (
      <Icon name={icon} size={glyph} color={ink} own />
    );
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: Math.round(size * 0.3) }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox={`0 0 ${cells} ${cells}`} style={StyleSheet.absoluteFill}>
        {/* The middle tone under the runs: no light seam where two rows meet on a fractional point. */}
        <Rect x={0} y={0} width={cells} height={cells} fill={tones[2]} />
        {ditherPaths(color, cells).map((p) => (
          <Path key={p.fill} d={p.d} fill={p.fill} />
        ))}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center, styles.shadow]}>{drawn(SHADOW)}</View>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{drawn(ON_TILE)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { overflow: "hidden", borderCurve: "continuous" },
  center: { alignItems: "center", justifyContent: "center" },
  shadow: { top: 1, bottom: -1 },
});
