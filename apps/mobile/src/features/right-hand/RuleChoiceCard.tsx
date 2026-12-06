import { type Message, useCardProposals, useDecideProposals } from "@agenteschat/client";
import { type RuleChoiceCard, ruleChoiceDecision, ruleChoicePicked } from "@agenteschat/client/lib/action-cards";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useOrg } from "@/providers/org";
import { Button, Text } from "@/ui";
import { type AskAnswer, AskButtons, AskCard, AskFoot } from "../chat/asks";
import { useFailed } from "../routines/hooks";
import { useDirectory, useMeId, useWhen } from "../shared/hooks";

/**
 * The right hand's card of a rule for every agent, or of agents' instructions that disagree, as on the web: a button
 * per choice for the person it is for, nothing applied before they pick. Picked, how it ended and Undo.
 */
export function RuleChoiceView({ message: m, card }: { message: Message; card: RuleChoiceCard }) {
  const { t } = useTranslation();
  const { orgId } = useOrg();
  const meId = useMeId();
  const dir = useDirectory();
  const when = useWhen();
  const failed = useFailed();
  const rows = useCardProposals(orgId, card.proposalIds);
  const decide = useDecideProposals(orgId);
  if (rows.length < card.proposalIds.length) return null;
  const handles = (ids: string[]) =>
    ids.map((id) => {
      const a = dir.anyAgent(id);
      return a ? `@${a.handle}` : t("channel.unknownAgent");
    });
  const wordsOf = (c: RuleChoiceCard["choices"][number]) =>
    c.key === "all"
      ? t("rightHand.rules.applyAll")
      : c.key === "just"
        ? t("rightHand.rules.justAgent", { agent: handles(c.agentIds).join(" ") })
        : c.label;
  const conflict = card.choices.some((c) => c.key === "line");
  const pending = rows.some((p) => p.status === "pending");
  const picked = card.choices[ruleChoicePicked(card, rows)];
  const pick = (c: RuleChoiceCard["choices"][number]) =>
    decide.mutate(ruleChoiceDecision(card, c), { onError: failed });

  let answer: AskAnswer | null = null;
  if (!pending) {
    const applied = rows.filter((p) => picked?.accept.includes(p.id));
    const undone = applied.length > 0 && applied.every((p) => p.status === "undone");
    const outcome = !picked
      ? t("proposals.stale")
      : picked.key === "all"
        ? t("rightHand.rules.appliedAll")
        : picked.key === "just"
          ? t("rightHand.rules.keptFor", { agent: handles(picked.agentIds).join(" ") })
          : t("rightHand.rules.picked", { label: picked.label });
    const at = rows
      .map((p) => p.undoneAt ?? p.decidedAt)
      .filter(Boolean)
      .sort()
      .at(-1);
    answer = {
      done: !!picked && picked.accept.length > 0 && !undone,
      words: undone ? `${outcome} · ${t("rightHand.card.undone")}` : outcome,
      time: at ? when.short(at) : undefined,
      actions:
        applied.length > 0 && applied.every((p) => p.undoable) ? (
          <Button
            variant="ghost"
            size="card"
            label={t("rightHand.card.undo")}
            loading={decide.isPending}
            onPress={() => decide.mutate({ undo: applied.map((p) => p.id) }, { onError: failed })}
          />
        ) : null,
    };
  }
  const [first, second] = card.choices;
  const choiceButton = (c: RuleChoiceCard["choices"][number], variant: "primary" | "secondary") => (
    <Button
      key={`${c.key}:${c.line}`}
      variant={variant}
      size="card"
      wide
      label={wordsOf(c)}
      disabled={decide.isPending}
      onPress={() => pick(c)}
    />
  );
  const decision =
    card.forUserId !== meId || !first || !second ? null : conflict ? (
      <View style={styles.choices}>{card.choices.map((c) => choiceButton(c, "secondary"))}</View>
    ) : (
      <AskButtons primary={choiceButton(first, "primary")} secondary={choiceButton(second, "secondary")} />
    );
  return (
    <AskCard
      id={card.proposalIds[0] as string}
      kind="proposal"
      agentId={m.author.id ?? ""}
      waitsFor={pending && card.forUserId === meId ? "you" : null}
      answer={answer}
      lead={t(conflict ? "rightHand.rules.conflictTitle" : "rightHand.rules.spreadTitle")}
      body={
        conflict ? (
          <View style={styles.lines}>
            {card.choices.map((c) => (
              <View key={c.line}>
                <Text variant="footnote" tone="ink" style={styles.who}>
                  {handles(c.agentIds).join(", ")}
                </Text>
                <Text variant="footnote" tone="muted">
                  {c.line}
                </Text>
              </View>
            ))}
          </View>
        ) : undefined
      }
      foot={decision ? <AskFoot>{decision}</AskFoot> : undefined}
    />
  );
}

const styles = StyleSheet.create({
  lines: { gap: 8 },
  choices: { gap: 8 },
  who: { fontWeight: "600" },
});
