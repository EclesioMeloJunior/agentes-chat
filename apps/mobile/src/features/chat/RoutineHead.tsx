import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { IconTile, Text, useFontScale } from "@/ui";
import { os } from "@/ui/Text";
import { variantMetrics } from "@/ui/type-scale";
import { useColors } from "../shared/hooks";
import { type LineMetrics, routineTileSize } from "./routine-head";

/** Its two lines: what it is as a card's title, the word under it as what supports it. */
const NAME = "cardTitle";
const KIND = "footnote";
/** Taps on "Ver relatório" (an 18-point line) reach 44 points without spreading it. */
const REPORT_SLOP = { top: 13, bottom: 13, left: 6, right: 6 };

const scaled = ({ fontSize = 17, lineHeight = 22 }: { fontSize?: number; lineHeight?: number }, k: number) =>
  ({ fontSize: fontSize * k, lineHeight: lineHeight * k }) satisfies LineMetrics;

/**
 * What a head opens: a routine's run (its name, and the report the run left: whether it is unfolded, and the switch),
 * or a reminder (`forName`: whom it is for, null when it is for the viewer).
 */
export type HeadOf =
  | { kind: "routine"; name: string; report: { open: boolean; onToggle: () => void } | null }
  | { kind: "reminder"; forName: string | null };

/**
 * The top of a message a routine left: the routine's tile (Rotinas' own), its name on one line and "Rotina" under it
 * ("Rotina · Ver relatório" when the run left a report), then a hairline over the words. A reminder's opens the same
 * way with the bell's tile, "Reminder" and whom it is for ("For you"): its routine is named with its own words,
 * which follow. The tile is as tall as the name's line and stands beside it alone (`routineTileSize`). A tap opens the
 * routine (`onOpen`; none when the message doesn't say which); "Ver relatório" unfolds the report, also an action of
 * the whole head for a screen reader.
 */
export function RoutineHead({ of, onOpen }: { of: HeadOf; onOpen: (() => void) | null }) {
  const { t } = useTranslation();
  const c = useColors();
  const k = useFontScale();
  const tile = routineTileSize(scaled(variantMetrics(os, NAME), k));
  const routine = of.kind === "routine";
  const report = routine ? of.report : null;
  // A routine's name with what it is under it; a reminder's kind with whom it is for.
  const title = routine ? of.name : t("channel.reminder");
  const kind = routine
    ? t("channel.routineKind")
    : of.forName
      ? t("channel.reminderFor", { name: of.forName })
      : t("channel.reminderForYou");
  const reportWord = report ? t(report.open ? "channel.routineReportHide" : "channel.routineReport") : "";
  return (
    <View>
      <Pressable
        onPress={onOpen ?? undefined}
        disabled={!onOpen}
        accessibilityRole={onOpen ? "button" : undefined}
        accessibilityLabel={`${title}, ${kind}`}
        accessibilityHint={onOpen ? t(routine ? "channel.routineTagTip" : "channel.reminderTip") : undefined}
        accessibilityActions={report ? [{ name: "report", label: reportWord }] : undefined}
        onAccessibilityAction={report ? () => report.onToggle() : undefined}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
      >
        <IconTile icon={routine ? "clock" : "bell"} size={tile} />
        <View style={styles.words}>
          <Text variant={NAME} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.kindLine}>
            <Text variant={KIND} tone="faint" numberOfLines={1}>
              {report ? `${kind} · ` : kind}
            </Text>
            {report ? (
              <Pressable
                onPress={report.onToggle}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                hitSlop={REPORT_SLOP}
                style={({ pressed }) => [styles.shrink, pressed && styles.pressed]}
              >
                <Text variant={KIND} tone="muted" numberOfLines={1} style={styles.medium}>
                  {reportWord}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Pressable>
      <View style={[styles.line, { backgroundColor: c.line2 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  // Both lines are one line each: the tile stays on the first.
  words: { flex: 1, minWidth: 0 },
  kindLine: { flexDirection: "row", alignItems: "center" },
  line: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  medium: { fontWeight: "600" },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
