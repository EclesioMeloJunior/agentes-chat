import { useRelayOpen } from "@agenteschat/client";
import { errorCode, errorText } from "@agenteschat/client/lib/errors";
import { connectOnWebLink, useRelayWatch } from "@agenteschat/client/lib/relay";
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Share, StyleSheet, View } from "react-native";
import { useServer } from "@/lib/server";
import { Button, Text, useToast } from "@/ui";
import { router } from "@/ui/navigation";
import { Page } from "../me/parts";
import { useOrgId } from "../shared/hooks";
import { type ConnectEnd, useAnnounceConnected } from "./connect";
import { packageHandoffLink } from "./logic";
import { connectorsHref } from "./nav";

/** A sign-in's state lives 10 minutes on the server (`OAUTH_STATE_TTL_MS`). */
const STATE_MS = 10 * 60_000;

/**
 * The sign-ins waiting to be handed to a computer, by their sign-in: the page, and how to start one again the same way.
 * Kept here, never in a screen's address.
 */
const pending = new Map<
  string,
  { authorizeUrl: string; packagePath?: string | undefined; restart: () => Promise<ConnectEnd> }
>();

/** The hand-off screen for a sign-in through the computer (`ComputerHandoffScreen`). */
export function openComputerHandoff(input: {
  authorizeUrl: string;
  pendingId: string;
  name: string;
  service?: string;
  /** A server by its address (no `service`): the web's connect dialog opens with it. */
  address?: string;
  packagePath?: string;
  restart: () => Promise<ConnectEnd>;
}) {
  pending.set(input.pendingId, {
    authorizeUrl: input.authorizeUrl,
    packagePath: input.packagePath,
    restart: input.restart,
  });
  router.push(
    connectorsHref("/computer", {
      pending: input.pendingId,
      name: input.name,
      service: input.service,
      address: input.service ? undefined : input.address,
    }) as never,
  );
}

/**
 * A sign-in through the computer started on the phone (ADR 0299): the vendor sends it back only to an app on a
 * computer, and none on the phone can catch it. A desktop app of the person's that answered opens it in its computer's
 * browser ("Open on Ana's MacBook"), and the screen closes once it connected there; with none, the link to this
 * service (or this address) in agentes.chat on the web, to copy or share to a computer. Refused, expired or gone, it
 * starts again the same way.
 */
export function ComputerHandoffScreen({
  pendingId,
  name,
  service,
  address,
}: {
  pendingId: string;
  name: string;
  service?: string;
  address?: string;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const orgId = useOrgId();
  const server = useServer();
  const announce = useAnnounceConnected();
  const { devices, done } = useRelayWatch(pendingId);
  const open = useRelayOpen(orgId);
  const [sentTo, setSentTo] = useState<{ device: string; deviceId: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const [gone, setGone] = useState(false);
  const waiting = pending.get(pendingId);
  const authorizeUrl = waiting?.authorizeUrl;
  // A generic connector form would lose the package's personal grant and selection of agents.
  const fromPackage = !service && !address;
  const link = fromPackage
    ? packageHandoffLink(server, orgId, waiting?.packagePath)
    : connectOnWebLink(server, orgId, { ...(service ? { service } : {}), ...(address ? { address } : {}) });
  const ready = devices.filter((d) => !d.busy);
  const busy = devices.filter((d) => d.busy);
  useEffect(() => {
    const expiry = setTimeout(() => setExpired(true), STATE_MS);
    return () => clearTimeout(expiry);
  }, []);
  // The app it was sent to found its port taken: it opened nothing there.
  const sentBusy = sentTo !== null && busy.some((d) => d.deviceId === sentTo.deviceId);
  useEffect(() => {
    if (sentBusy) setSentTo(null);
  }, [sentBusy]);
  const over = expired || gone || Boolean(done?.error);
  const startAgain = async () => {
    pending.delete(pendingId);
    router.back();
    const end = await waiting?.restart();
    if (end?.kind === "failed") toast({ title: end.text, icon: "x" });
  };

  const announced = useRef(false);
  useEffect(() => {
    if (!done?.connectionId || announced.current) return;
    announced.current = true;
    pending.delete(pendingId);
    void announce(done.connectionId, done.outcome ?? "connected", { fromPackage });
    router.back();
  }, [done, announce, pendingId, fromPackage]);

  const said = done?.error
    ? t("connectFlow.computer.failed", { name })
    : expired || gone
      ? t("connectFlow.computer.expired")
      : sentTo
        ? t("connectFlow.computer.openedOn", { device: sentTo.device })
        : [
            ...busy.map((d) => t("connectFlow.computer.busy", { device: d.device, name })),
            ...(ready.length > 0
              ? [t("connectFlow.computer.ready", { device: ready.map((d) => d.device).join(", ") })]
              : []),
          ].join(" ") || null;

  return (
    <Page title={name}>
      <View style={styles.box}>
        <Text variant="callout">{t("connectFlow.computer.phone.text", { name })}</Text>
        {said ? (
          <Text variant="footnote" tone="faint" accessibilityLiveRegion="polite">
            {said}
          </Text>
        ) : null}
        {over && waiting ? (
          <Button variant="primary" label={t("connectFlow.computer.startAgain")} onPress={() => void startAgain()} />
        ) : null}
        {authorizeUrl && !over
          ? ready.map((d) => (
              <Button
                key={d.deviceId}
                variant="primary"
                label={t("connectFlow.computer.openOn", { device: d.device })}
                loading={open.isPending && open.variables?.deviceId === d.deviceId}
                onPress={() =>
                  open.mutate(
                    { pendingId, authorizeUrl, deviceId: d.deviceId },
                    {
                      onSuccess: () => setSentTo({ device: d.device, deviceId: d.deviceId }),
                      onError: (error) =>
                        errorCode(error) === "connector.relay_gone" || errorCode(error) === "connector.relay_url"
                          ? setGone(true)
                          : toast({ title: errorText(t, error), icon: "x" }),
                    },
                  )
                }
              />
            ))
          : null}
        {link ? (
          <>
            <Button
              variant={ready.length > 0 || over ? "secondary" : "primary"}
              label={t("connectFlow.computer.phone.copy")}
              onPress={() =>
                void Clipboard.setStringAsync(link).then(() => toast({ title: t("connectFlow.computer.phone.copied") }))
              }
            />
            <Button
              variant="secondary"
              label={t("connectFlow.computer.phone.share")}
              onPress={() => void Share.share({ message: link }).catch(() => undefined)}
            />
          </>
        ) : null}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  box: { gap: 16, paddingHorizontal: 16, paddingTop: 24 },
});
