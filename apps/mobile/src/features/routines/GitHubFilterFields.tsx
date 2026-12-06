import type { GitHubRoutineFilter, RoutineEvent } from "@agenteschat/client";
import {
  MAX_RUNS_PER_PR,
  runsPerPrOf,
  splitLogins,
  splitPaths,
  splitRepos,
} from "@agenteschat/client/lib/routine-github";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, TextInput, View } from "react-native";
import { fieldText, GroupedField, GroupedFooter, GroupedHeader, GroupedList, GroupedRow, Text } from "@/ui";
import { useColors, useDirectory } from "../shared/hooks";

type ListKey = "repos" | "prAuthors" | "paths" | "ignorePaths";
const SPLIT = { repos: splitRepos, prAuthors: splitLogins, paths: splitPaths, ignorePaths: splitPaths };

/**
 * A GitHub pull request routine's filters on the phone (the web's `GitHubRoutineFilters`): lists typed with commas or
 * spaces, the two switches, whose comments count, and the runs a pull request gets a day. `onValid`: whether all
 * that's typed is something the routine takes.
 */
export function GitHubFilterFields({
  event,
  value,
  onChange,
  onValid,
}: {
  event: RoutineEvent;
  value: GitHubRoutineFilter;
  onChange: (next: (x: GitHubRoutineFilter) => GitHubRoutineFilter) => void;
  onValid: (valid: boolean) => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const dir = useDirectory();
  const members = useMemo(
    () => [...dir.memberById.values()].sort((a, b) => a.name.localeCompare(b.name)),
    [dir.memberById],
  );
  const [text, setText] = useState(() => ({
    repos: value.repos.join(", "),
    prAuthors: value.prAuthors.join(", "),
    paths: value.paths.join(", "),
    ignorePaths: value.ignorePaths.join(", "),
    cap: String(value.maxRunsPerPr),
  }));
  const bad = (key: ListKey) => SPLIT[key](text[key]).invalid.length > 0;
  const capBad = runsPerPrOf(text.cap) === null;
  const type = (key: ListKey | "cap", typed: string) => {
    const next = { ...text, [key]: typed };
    setText(next);
    const lists = (["repos", "prAuthors", "paths", "ignorePaths"] as const).map((k) => SPLIT[k](next[k]));
    const cap = runsPerPrOf(next.cap);
    onValid(cap !== null && lists.every((l) => l.invalid.length === 0));
    onChange((x) =>
      key === "cap" ? { ...x, maxRunsPerPr: cap ?? x.maxRunsPerPr } : { ...x, [key]: SPLIT[key](typed).valid },
    );
  };
  const input = [fieldText("callout"), styles.input, { color: c.ink }];
  const field = (key: ListKey, label: string, example: string, invalid: string) => (
    <>
      <GroupedList>
        <GroupedField stacked label={label}>
          <TextInput
            value={text[key]}
            onChangeText={(typed) => type(key, typed)}
            placeholder={example}
            placeholderTextColor={c.faint}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={label}
            style={input}
          />
        </GroupedField>
      </GroupedList>
      {bad(key) ? (
        <Text variant="footnote" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
          {invalid}
        </Text>
      ) : (
        <GroupedFooter>{example}</GroupedFooter>
      )}
    </>
  );
  return (
    <>
      <GroupedHeader>{t("routines.github.title")}</GroupedHeader>
      {field("repos", t("routines.github.repos"), t("routines.github.reposExample"), t("routines.github.reposInvalid"))}
      <View style={styles.gap} />
      <GroupedList>
        <GroupedRow
          label={t("routines.github.byOurAgents")}
          labelLines={0}
          toggle={value.byOurAgents}
          onPress={() => onChange((x) => ({ ...x, byOurAgents: !x.byOurAgents }))}
        />
      </GroupedList>
      <View style={styles.gap} />
      {field(
        "prAuthors",
        t("routines.github.authors"),
        t("routines.github.authorsExample"),
        t("routines.github.authorsInvalid"),
      )}
      {event === "github.pr_comment" ? (
        <>
          <GroupedHeader>{t("routines.github.commenters")}</GroupedHeader>
          <GroupedList>
            {members.map((m) => {
              const on = value.commentAuthors.includes(m.userId);
              return (
                <GroupedRow
                  key={m.userId}
                  label={m.name}
                  toggle={on}
                  onPress={() =>
                    onChange((x) => ({
                      ...x,
                      commentAuthors: on
                        ? x.commentAuthors.filter((id) => id !== m.userId)
                        : [...x.commentAuthors, m.userId],
                    }))
                  }
                />
              );
            })}
          </GroupedList>
          <GroupedFooter>{t("routines.github.commentersHint")}</GroupedFooter>
        </>
      ) : null}
      <View style={styles.gap} />
      {field("paths", t("routines.github.paths"), t("routines.github.pathsExample"), t("routines.github.pathsInvalid"))}
      <View style={styles.gap} />
      {field(
        "ignorePaths",
        t("routines.github.ignorePaths"),
        t("routines.github.ignorePathsExample"),
        t("routines.github.pathsInvalid"),
      )}
      <View style={styles.gap} />
      <GroupedList>
        <GroupedRow
          label={t("routines.github.sameRepoOnly")}
          labelLines={0}
          toggle={value.sameRepoOnly}
          onPress={() => onChange((x) => ({ ...x, sameRepoOnly: !x.sameRepoOnly }))}
        />
        <GroupedField stacked label={t("routines.github.cap")}>
          <TextInput
            value={text.cap}
            onChangeText={(typed) => type("cap", typed)}
            keyboardType="number-pad"
            accessibilityLabel={t("routines.github.cap")}
            style={input}
          />
        </GroupedField>
      </GroupedList>
      {capBad ? (
        <Text variant="footnote" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
          {t("routines.github.capInvalid", { max: MAX_RUNS_PER_PR })}
        </Text>
      ) : (
        <GroupedFooter>{t("routines.github.capExample", { max: MAX_RUNS_PER_PR })}</GroupedFooter>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  gap: { height: 10 },
  input: { paddingVertical: 2, paddingHorizontal: 0 },
  error: { paddingTop: 7, paddingHorizontal: 16 },
});
