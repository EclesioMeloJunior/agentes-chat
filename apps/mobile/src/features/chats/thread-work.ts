import type { ThreadInfo } from "@agenteschat/client";
import { hasThreadWork } from "@agenteschat/client/lib/threads";
import type { TFunction } from "i18next";
import { Alert } from "react-native";

/**
 * Before closing or archiving threads: work still on in one of them (`hasThreadWork`: what the task manager lists)
 * asks first, as the web does: stop it and go on, or let it finish (its reply lands in the closed thread without
 * reopening it). `go(stop)` runs the action; with no work it runs at once.
 */
export function askThreadWork(
  t: TFunction,
  threads: ThreadInfo[],
  action: "close" | "archive",
  go: (stop: boolean) => void,
) {
  const working = threads.filter(hasThreadWork);
  if (working.length === 0) return go(false);
  Alert.alert(t("threads.work.titleMany", { count: working.length }), undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: t(`threads.work.stop.${action}`), style: "destructive", onPress: () => go(true) },
    { text: t(`threads.work.later.${action}`), onPress: () => go(false) },
  ]);
}
