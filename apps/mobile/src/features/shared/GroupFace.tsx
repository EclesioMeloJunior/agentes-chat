import { memo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Icon, Text } from "@/ui";
import { AgentFace, Face } from "./Face";
import { useColors } from "./hooks";

/** The most faces a group's face shows: four, or three and how many else. */
const FACES = 4;

/** Where each cell sits in the box (`side` the box, `cell` a face, `gap` between them), by how many it holds. */
function places(count: number, side: number, cell: number, gap: number): [number, number][] {
  const far = cell + gap;
  if (count === 1) return [[0, 0]];
  if (count === 2)
    return [
      [0, 0],
      [far, far],
    ];
  if (count === 3)
    return [
      [0, 0],
      [far, 0],
      [(side - cell) / 2, far],
    ];
  return [
    [0, 0],
    [far, 0],
    [0, far],
    [far, far],
  ];
}

/**
 * A conversation of several as one face, as the web's: a personal workspace's group conversation (ADR 0159, amendment
 * of 2026-11-26) and, on the phone, every channel in place of a # (amendment of 2026-11-29). Its agents' own tiles
 * first, then its people's faces, in the box of one face: two on a diagonal, three as two over one, four as two by two,
 * more as three and "+N". With no one, an empty tile with the people mark. Still frames: it sits in lists and bars.
 * Each agent at work in it (`working`) wears its own aura, never one sign for the group (ADR 0084 §26).
 */
export const GroupFace = memo(function GroupFace({
  agentIds,
  personIds = [],
  count,
  size,
  tile,
  working,
}: {
  /** Its agents, in the order they joined (the channel list's `agentIds`). */
  agentIds: readonly string[];
  /** Its people other than the viewer, in the order they joined (the channel list's `personIds`). */
  personIds?: readonly string[];
  /** How many it has in all, when the ids hold only the first ones. */
  count?: number;
  size: number;
  /**
   * The fill of the "+N" tile and of the empty one: the sunken tone, a step off a list's page, unless what it stands on
   * is in that tone (Android's bar, `ChannelPill`) and hands it one of its own.
   */
  tile?: string | undefined;
  /** Its agents at work now: their faces wear their aura. */
  working?: readonly string[] | undefined;
}) {
  const c = useColors();
  // On Android the bar, sheets and lists all sit on surfaces as light as the sunken tone: the tonal fill is a step
  // off any of them.
  const fill = tile ?? (Platform.OS === "android" ? c.tonal : c.sunken);
  const members = [
    ...agentIds.map((id) => ({ type: "agent" as const, id })),
    ...personIds.map((id) => ({ type: "person" as const, id })),
  ];
  const total = Math.max(count ?? members.length, members.length);
  const shown = members.slice(0, total > FACES ? FACES - 1 : FACES);
  const more = total - shown.length;
  const box = { width: size, height: size };
  if (shown.length === 0)
    return (
      <View
        style={[styles.empty, box, { borderRadius: Math.round(size * 0.3), backgroundColor: fill }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon name="members" size={Math.round(size * 0.4)} color={c.faint} />
      </View>
    );
  const cells = shown.length + (more > 0 ? 1 : 0);
  const gap = Math.max(2, Math.round(size / 18));
  const cell = cells === 1 ? size : (size - gap) / 2;
  const at = places(cells, size, cell, gap);
  return (
    <View style={box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((m, i) => (
        <View key={`${m.type}:${m.id}`} style={[styles.cell, { left: at[i]?.[0] ?? 0, top: at[i]?.[1] ?? 0 }]}>
          {m.type === "agent" ? (
            <AgentFace agentId={m.id} size={cell} live={false} framed aura={working?.includes(m.id) ?? false} />
          ) : (
            <Face who={m} size={cell} live={false} />
          )}
        </View>
      ))}
      {more > 0 ? (
        <View
          style={[
            styles.cell,
            styles.more,
            {
              left: at[cells - 1]?.[0] ?? 0,
              top: at[cells - 1]?.[1] ?? 0,
              width: cell,
              height: cell,
              borderRadius: Math.round(cell * 0.3),
              backgroundColor: fill,
            },
          ]}
        >
          <Text
            variant="caption"
            tone="muted"
            style={[styles.count, { fontSize: Math.max(9, Math.round(size * 0.22)) }]}
          >
            {`+${more}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  empty: { alignItems: "center", justifyContent: "center" },
  cell: { position: "absolute" },
  more: { alignItems: "center", justifyContent: "center" },
  count: { fontWeight: "600", fontVariant: ["tabular-nums"] },
});
