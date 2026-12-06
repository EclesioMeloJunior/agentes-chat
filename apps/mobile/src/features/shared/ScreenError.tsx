import { shortErrorId } from "@agenteschat/adapters/error-reports";
import { errorWords } from "@agenteschat/client/lib/errors";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { appVersionText, onReportsStarted, reportError, reportsOn } from "@/lib/error-reports";
import { PERF_BENCH } from "@/lib/perf-bench";
import { Button, EmptyState, IconButton, Text } from "@/ui";
import { noteError } from "../preview/tour";
import { useColors } from "./hooks";
import { copyText, MONO } from "./parts";

/**
 * A screen that broke while drawing (an error thrown in render or in an effect), in place of the app closing, in the
 * web's crash look: the agent dizzy, the title, one line, "Tentar de novo" (draws it again), then the report's code
 * (copied with the version), the app's version and build, and the error's own words behind "Detalhes". Errors outside
 * drawing (a tap's handler) still end the app.
 */
export function ScreenError({ error, retry }: ErrorBoundaryProps) {
  // A measuring build keeps what broke beside its pictures.
  useEffect(() => {
    if (PERF_BENCH) noteError(error);
  }, [error]);
  const { t } = useTranslation();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [id] = useState(() => reportError(error));
  const on = useSyncExternalStore(onReportsStarted, reportsOn);
  const code = on ? shortErrorId(id) : null;
  const version = appVersionText();
  const words = errorWords(error);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (text: string) =>
    void copyText(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1400);
    });
  return (
    <ScrollView
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
    >
      <EmptyState
        size="page"
        agent
        mood="dizzy"
        title={t("empty.crashTitle")}
        subtitle={t("mobile.crash.text")}
        action={<Button variant="primary" icon="undo" label={t("mobile.crash.retry")} onPress={() => void retry()} />}
      />
      <View style={styles.facts}>
        {code ? (
          <View style={styles.line}>
            <Text variant="footnote" tone="muted" selectable>
              {t("empty.supportCode")}{" "}
              <Text variant="label" tone="ink">
                {code}
              </Text>
            </Text>
            <IconButton
              small
              icon={copied ? "check" : "copy"}
              label={copied ? t("common.copied") : t("common.copy")}
              onPress={() => copy(`${code} · ${version}`)}
            />
          </View>
        ) : null}
        <Text variant="footnote" tone="muted" selectable>
          {t("empty.appVersion", { version })}
        </Text>
        {words ? (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
            <Text variant="footnote" tone="muted" style={styles.toggle}>
              {t("empty.crashDetails")}
            </Text>
          </Pressable>
        ) : null}
        {open ? (
          <View style={[styles.words, { backgroundColor: c.sunken }]}>
            <Text variant="caption" tone="muted" selectable style={styles.mono}>
              {words}
            </Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24 },
  // EmptyState ends with 32 below its way out: the facts sit 16 under it, as the web's column gap.
  facts: { alignItems: "center", gap: 4, marginTop: -16 },
  line: { flexDirection: "row", alignItems: "center", gap: 4 },
  toggle: { paddingVertical: 8 },
  words: { alignSelf: "stretch", borderRadius: 14, padding: 12 },
  mono: { fontFamily: MONO },
});
