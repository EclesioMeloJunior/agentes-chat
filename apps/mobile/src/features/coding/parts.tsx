import type { CodeChangeStatus } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, Text, View } from "react-native";
import { fonts, useTheme } from "@/ui";
import { CHANGE_LETTER } from "./logic";

/** The row tile's size and corner, as every icon tile of a grouped row (`IconTile`: iOS's 30, Android's 40 avatar). */
const TILE = Platform.OS === "android" ? 40 : 30;

/**
 * A change's letter (`git status`: M, A, D, R, U) in a grouped row's tile, in the tile's place and shape as the rows'
 * icons are: amber for a change, green for a new file, red for a removed one, the agents' blue for a move. The letter
 * in the page's color: white on light's dark fills, near black on dark's light ones. VoiceOver reads its kind in words.
 */
export function ChangeTile({ status }: { status: CodeChangeStatus }) {
  const { t } = useTranslation();
  const c = useTheme().colors;
  const tint =
    status === "added" || status === "untracked"
      ? c.ok
      : status === "deleted"
        ? c.danger
        : status === "renamed"
          ? c.agent
          : c.warn;
  return (
    <View
      style={[styles.tile, { backgroundColor: tint }]}
      accessible
      accessibilityLabel={t(`codeSessions.gitTab.status.${status}`)}
    >
      <Text allowFontScaling={false} style={[styles.letter, { color: c.bg }]}>
        {CHANGE_LETTER[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: Math.round(TILE * 0.23),
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  letter: { fontFamily: fonts.mono, fontSize: Math.round(TILE * 0.45), fontWeight: "700" },
});
