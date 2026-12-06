import type { Approval } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Button, HoldButton, IconButton } from "@/ui";
import type { ButtonSize } from "@/ui/Button";
import { showActionSheet } from "../shared/PickerSheet";
import { approveAlwaysHint, approveAlwaysLabel, approveAlwaysOffered } from "./logic";
import { useWhenAsks } from "./when-asks";

/** One entry of a decision's ⋯: its words, what it does under them, the choice it changes as it is now. */
export interface DecisionEntry {
  label: string;
  sub?: string | undefined;
  value?: string | undefined;
  icon: "check" | "shield";
  onPress: () => void;
}

/**
 * What a request's ⋯ holds, as on the web's card: "Aprovar sempre" ("Aprovar sempre leituras", "Sempre nesta rotina")
 * where the request offers it and the person decides it, with what it covers and where to undo it under its name; and
 * "Mudar quando perguntar" with the agent's choice now, for who decides it and may set the agent's level.
 * `onAlways: null` leaves "Aprovar sempre" out (a row whose run's ⋯ holds it).
 */
export function useApprovalEntries(
  a: Approval | undefined,
  name: string,
  onAlways: (() => void) | null,
): DecisionEntry[] {
  const { t } = useTranslation();
  const when = useWhenAsks(a);
  if (a?.status !== "pending") return [];
  const entries: DecisionEntry[] = [];
  if (onAlways && a.canDecide && approveAlwaysOffered(a))
    entries.push({
      label: approveAlwaysLabel(t, a),
      sub: approveAlwaysHint(t, a, name || t("channel.unknownAgent")),
      icon: "check",
      onPress: onAlways,
    });
  if (when.shown)
    entries.push({ label: t("approvalsLevel.change"), value: when.value, icon: "shield", onPress: when.open });
  return entries;
}

/**
 * A request's decision, the same on every surface of the phone: Recusar, then Aprovar (held for a second when the risk
 * is high), then the ⋯ with the rest when there is any (`useApprovalEntries`). Side by side each is as wide as its words
 * and they share what is left; when they don't fit (a narrow phone, a long translation, a larger text) Aprovar and its
 * ⋯ go under Recusar, each line full width, so no label is ever cut.
 */
export function ApprovalDecision({
  high,
  label,
  refuseLabel,
  onApprove,
  onRefuse,
  disabled = false,
  loading = false,
  size = "card",
  more = [],
  moreTitle = "",
}: {
  high: boolean;
  /** Aprovar's words ("Segure para aprovar" when held). */
  label: string;
  refuseLabel: string;
  onApprove: () => void;
  onRefuse: () => void;
  disabled?: boolean;
  loading?: boolean;
  size?: ButtonSize;
  more?: DecisionEntry[];
  /** The ⋯ sheet's title: what the request does. */
  moreTitle?: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <View style={styles.cell}>
        <Button variant="secondary" size={size} wide label={refuseLabel} disabled={disabled} onPress={onRefuse} />
      </View>
      <View style={[styles.cell, styles.approve]}>
        <View style={styles.grow}>
          {high ? (
            <HoldButton size={size} label={label} disabled={disabled} onConfirm={onApprove} />
          ) : (
            <Button
              variant="primary"
              size={size}
              wide
              label={label}
              // Working on it: the spinner says so, without the dimmed look.
              disabled={disabled && !loading}
              loading={loading}
              onPress={onApprove}
            />
          )}
        </View>
        {more.length > 0 ? (
          <IconButton
            icon="more"
            small
            label={t("common.more")}
            disabled={disabled}
            onPress={() => showActionSheet(moreTitle, more)}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Each cell starts at its words' width (flex-basis auto) and grows into what is left; past the row, the second wraps.
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, alignSelf: "stretch" },
  cell: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  approve: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flexGrow: 1, flexShrink: 1 },
});
