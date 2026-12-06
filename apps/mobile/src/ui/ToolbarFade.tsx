import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";
import { withAlpha } from "./palette";
import { TOOLBAR_TOP } from "./toolbar-glass";

/**
 * How far the fade reaches over the screen's bottom edge: up to the top of the bottom toolbar's glass (`TOOLBAR_TOP`)
 * and 26 more above it, so a row goes soft before it reaches the glass instead of at its edge. From that edge, as the
 * system places the toolbar, whatever the bottom safe area (the iPhone SE has none).
 */
export const TOOLBAR_FADE = TOOLBAR_TOP + 26;

/** Where it starts to show and how strong it gets at the screen's foot: a light touch, the rows still read under it. */
const STOPS = [0, 0.45, 1] as const;
const ALPHAS = [0, 0.62, 0.9] as const;

/**
 * A light fade at the foot of a root that carries the iPhone's bottom toolbar (`features/dock`), in the screen's own
 * color: the rows that pass under the toolbar's glass soften instead of passing sharp between its items. iOS 26 draws
 * a soft edge of its own under a bar only on the scroll view it finds for that edge, and under this toolbar it found
 * none: the rows stayed sharp in the Simulator's pictures, with react-native-screens told the list as well. Laid over
 * the list and under what stands at the foot (the work line's capsule), and never in the way of a touch.
 */
export function ToolbarFade({ color }: { color: string }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[withAlpha(color, ALPHAS[0]), withAlpha(color, ALPHAS[1]), withAlpha(color, ALPHAS[2])]}
      locations={STOPS}
      style={styles.fade}
    />
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: TOOLBAR_FADE },
});
