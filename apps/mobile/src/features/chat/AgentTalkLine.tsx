import { namesText } from "@agenteschat/client/lib/format";
import type { AgentTalkState } from "@agenteschat/client/lib/talk-line";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { LineIcon, Text } from "@/ui";
import { AgentFace } from "../shared/Face";
import { useColors } from "../shared/hooks";
import { useRowDirectory } from "./row-data";

/** The line's faces, the web's `xs`. */
const FACE = 18;
/** The arrows between the two sides, the web's. */
const ARROWS = 16;
/** How many faces each side shows; the names say the rest. */
const FACES = 3;

/**
 * One agent asking another, as the web's `AgentTalkLine` (`talk-line.ts`): the faces, then "Theo ⇄ Atlas" (the
 * kit's arrows icon), centred, with no verb, subject, place, time, preview or hairlines, and a state word only while it
 * isn't done (the agent's colour at work, amber when it waits on the reader, red when it failed). A tap opens the two
 * agents' conversation (`onOpen`).
 */
export function AgentTalkLine({
  askers,
  asked,
  state,
  onOpen,
  hint,
  below,
}: {
  askers: readonly string[];
  asked: readonly string[];
  state: AgentTalkState | null;
  onOpen?: () => void;
  /** What the line leaves out (why it failed), read to a screen reader. */
  hint?: string | null;
  below?: ReactNode;
}) {
  const { t } = useTranslation();
  const dir = useRowDirectory();
  const c = useColors();
  const nameOf = (id: string) => dir.agentById.get(id)?.name ?? t("mobile.chat.someone");
  const from = namesText(t, askers.map(nameOf), 2);
  const to = namesText(t, asked.map(nameOf), 2);
  const talking = t("agentTalk.talking", { from, to });
  const word = state ? t(state.key as "chat.consultPair.asking", state.values) : null;
  const tone = state?.tone === "failed" ? c.danger : state?.tone === "waiting" ? c.amberInk : c.agent;
  const faces = (ids: readonly string[], live: boolean) => (
    <View style={styles.faces}>
      {ids.slice(0, FACES).map((id, i) => (
        <View key={id} style={i > 0 ? [styles.stacked, { borderColor: c.bg }] : undefined}>
          <AgentFace
            agentId={id}
            size={FACE}
            live={false}
            mode={live && state?.tone === "working" ? "think" : "idle"}
          />
        </View>
      ))}
    </View>
  );
  return (
    <View style={styles.line}>
      <Pressable
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole="button"
        accessibilityLabel={[talking, word].filter(Boolean).join(", ")}
        accessibilityHint={hint || undefined}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.plate }]}
      >
        {faces(askers, false)}
        {faces(asked, true)}
        <View style={styles.words}>
          <Text variant="footnote" tone="ink2" style={styles.name}>
            {from}
          </Text>
          <LineIcon variant="footnote" name="swap" size={ARROWS} color={c.faint} />
          <Text variant="footnote" tone="ink2" style={styles.name}>
            {to}
            {word ? (
              <Text variant="footnote" style={[styles.word, { color: tone }]}>
                {`  ${word}`}
              </Text>
            ) : null}
          </Text>
        </View>
      </Pressable>
      {below}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { alignItems: "center", paddingHorizontal: 16, gap: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "100%",
    minHeight: 32,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  faces: { flexDirection: "row", alignItems: "center" },
  stacked: { marginLeft: -4, borderLeftWidth: 1.5, borderRadius: 5 },
  words: {
    flexDirection: "row",
    flexWrap: "wrap",
    flexShrink: 1,
    justifyContent: "center",
    alignItems: "flex-start",
    columnGap: 4,
  },
  name: { textAlign: "center" },
  word: { fontWeight: "600" },
});
