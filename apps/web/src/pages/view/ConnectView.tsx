import { ApiError } from "@agenteschat/client";
import { POSTGRES_MARK } from "@agenteschat/client/lib/databases";
import { errorText } from "@agenteschat/client/lib/errors";
import { parseRelayReturn } from "@agenteschat/client/lib/relay";
import type { ViewApi, ViewConnect, ViewConnectReturn } from "@agenteschat/client/lib/surface-view";
import { Button, Field, Input } from "@agenteschat/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConnectorIcon } from "@/components/ConnectorIcon";
import { takeFragment } from "@/lib/fragment";
import { navigateAway } from "@/lib/navigate";
import { sessionStore } from "@/lib/storage";
import { putViewLinkBack } from "@/lib/view-link";
import { ConnectedSaid, Said } from "./Said";

/**
 * This tab started a sign-in through the computer (ADR 0299): the vendor's page opens in a tab of its own, and this
 * one, said beforehand, takes the address it ends on when no app caught it (also after a reload).
 */
const VIA_COMPUTER = "agentes.viewViaComputer";

/** What the provider sent back to `/v/connect`, read once as the page first shows. */
type Back = { kind: "return"; input: ViewConnectReturn } | { kind: "failed" } | null;

/** What the provider sent, taken out of the address, and the link's token put back in its place. */
function backFromProvider(token: string | null): Back {
  const params = takeFragment();
  if (token) putViewLinkBack(token);
  if (!params) return null;
  const state = params.get("oauth_state");
  const code = params.get("oauth_code");
  // RFC 9207's `iss`, checked again as this page finishes a sign-in through the computer (ADR 0299).
  const iss = params.get("oauth_iss");
  if (state && code) return { kind: "return", input: { state, code, ...(iss ? { iss } : {}) } };
  if (params.get("mail") === "connected") return { kind: "return", input: { mail: "connected" } };
  if (params.has("oauth_error") || params.get("mail") === "failed") return { kind: "failed" };
  return null;
}

/**
 * A `connect` view (ADR 0187 §12): one button that starts the app's own sign-in in this tab, as the app's connect
 * dialog does; the provider sends the person back here, and this tab finishes with its session. A database instead
 * takes its connection string on the page, tested and sealed on our server, never in the chat.
 */
export function ConnectView({
  api,
  token,
  onError,
}: {
  api: ViewApi;
  /** The link's token, back in the address once a return is read. */
  token: string | null;
  onError: (error: unknown) => void;
}) {
  const { t } = useTranslation();
  const [back] = useState(() => backFromProvider(token));
  const page = useQuery({ queryKey: ["surface-view", "data", "connect"], queryFn: api.connect, retry: false });
  const [done, setDone] = useState(false);
  const { error } = page;
  useEffect(() => {
    if (error) onError(error);
  }, [error, onError]);

  const data = page.data;
  if (!data) {
    if (!page.isError) return <Said title={t("surface.view.opening")} busy />;
    return (
      <Said title={t("surface.view.failed.title")}>
        <Button variant="primary" size="lg" block onClick={() => void page.refetch()}>
          {t("common.retry")}
        </Button>
      </Said>
    );
  }
  if (done) return <ConnectedSaid title={t("connectFlow.done.title", { name: data.label })} data={data} />;
  return <ConnectForm api={api} data={data} back={back} onDone={() => setDone(true)} onError={onError} />;
}

/** The app's official mark before the page's title, as the connectors store shows it; a database's is Postgres'. */
function AppMark({ data }: { data: ViewConnect }) {
  const def = data.way === "database" ? { iconUrl: POSTGRES_MARK, brandColor: null } : data;
  return (
    <span className="sv-mark">
      <ConnectorIcon def={def} label={data.label} />
    </span>
  );
}

function ConnectForm({
  api,
  data,
  back,
  onDone,
  onError,
}: {
  api: ViewApi;
  data: ViewConnect;
  back: Back;
  onDone: () => void;
  onError: (error: unknown) => void;
}) {
  const { t, i18n } = useTranslation();
  const name = data.label;
  const [problem, setProblem] = useState<string | null>(
    back?.kind === "failed" ? t("surface.view.connect.failed", { name }) : null,
  );
  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === "view.gone") return onError(error);
    setProblem(errorText(t, error, i18n.language));
  };
  const [viaComputer, setViaComputer] = useState(() => sessionStore.get(VIA_COMPUTER) === "1");
  /** A sign-in through the computer's page, opened from here in a tab of its own (the click is the person's). */
  const [relayUrl, setRelayUrl] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const start = useMutation({
    meta: { silent: true },
    mutationFn: api.startConnect,
    onSuccess: ({ url, connected, via }) => {
      if (connected || !url) return onDone();
      if (via !== "computer") {
        sessionStore.remove(VIA_COMPUTER);
        return navigateAway(url);
      }
      // Its last page may not load (no app here catches it): said before leaving, and this tab stays to take it.
      sessionStore.set(VIA_COMPUTER, "1");
      setViaComputer(true);
      setRelayUrl(url);
    },
    onError: failed,
  });
  const complete = useMutation({
    meta: { silent: true },
    mutationFn: api.completeConnect,
    onSuccess: ({ connected }) => {
      if (!connected) return setProblem(t("surface.view.connect.notYet", { name }));
      sessionStore.remove(VIA_COMPUTER);
      onDone();
    },
    onError: failed,
  });
  // The address a sign-in through the computer ended on: never said back nor kept.
  const paste = (e: FormEvent) => {
    e.preventDefault();
    const back = parseRelayReturn(pasted);
    setPasted("");
    if (!back) return setProblem(t("connectFlow.computer.paste.wrong", { name }));
    if ("error" in back) return setProblem(t("surface.view.connect.failed", { name }));
    setProblem(null);
    complete.mutate(back);
  };
  const returned = back?.kind === "return" ? back.input : null;
  const { mutate: finish } = complete;
  // Once: a provider's code is good for one exchange.
  const finished = useRef(false);
  useEffect(() => {
    if (!returned || finished.current) return;
    finished.current = true;
    finish(returned);
  }, [returned, finish]);

  if (complete.isPending)
    return <Said title={t("connectAi.popup.title", { name })} busy mark={<AppMark data={data} />} />;
  if (data.way === "database") return <DatabaseForm api={api} data={data} onDone={onDone} onError={onError} />;
  return (
    <Said title={t("surface.view.title.connect", { name })} mark={<AppMark data={data} />}>
      <div className="sv-secret">
        {problem && <p className="sv-secret__note">{problem}</p>}
        {viaComputer && <p className="sv-secret__note">{t("connectFlow.computer.pasteAfter", { name })}</p>}
        {relayUrl ? (
          <Button
            variant="primary"
            size="lg"
            block
            onClick={() => {
              // Not `noopener`: such a tab gets no copy of this one's storage, where the page's session is kept, and
              // the vendor's return to /v/connect in it (the desktop app caught it) couldn't finish. The opener goes
              // at once, while the new tab is still blank.
              const tab = window.open(relayUrl, "_blank");
              if (tab) tab.opener = null;
            }}
          >
            {t("connectFlow.computer.continue", { name })}
          </Button>
        ) : (
          <Button variant="primary" size="lg" block loading={start.isPending} onClick={() => start.mutate()}>
            {t("surface.view.connect.signIn", { name })}
          </Button>
        )}
        {viaComputer && (
          <form onSubmit={paste} noValidate>
            <Field label={t("connectFlow.computer.paste.label")} example={t("connectFlow.computer.paste.own")}>
              <Input
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder="http://127.0.0.1"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Button type="submit" block disabled={!pasted.trim()} loading={complete.isPending}>
              {t("connectFlow.computer.paste.finish")}
            </Button>
          </form>
        )}
      </div>
    </Said>
  );
}

function DatabaseForm({
  api,
  data,
  onDone,
  onError,
}: {
  api: ViewApi;
  data: ViewConnect;
  onDone: () => void;
  onError: (error: unknown) => void;
}) {
  const { t, i18n } = useTranslation();
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const connect = useMutation({
    meta: { silent: true },
    gcTime: 0,
    mutationFn: api.connectDatabase,
    onSuccess: () => {
      setUrl("");
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "view.gone") return onError(error);
      setProblem(errorText(t, error, i18n.language));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return setProblem(t("surface.view.connect.database.empty"));
    setProblem(null);
    connect.mutate(url.trim(), { onSettled: () => connect.reset() });
  };
  return (
    <Said title={t("surface.view.title.connect", { name: data.label })} mark={<AppMark data={data} />}>
      <form className="sv-secret" onSubmit={submit} noValidate>
        <Field label={t("database.url")} error={problem ?? undefined}>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={url}
            placeholder={t("database.urlPlaceholder")}
            invalid={Boolean(problem)}
            disabled={connect.isPending}
            onChange={(e) => setUrl(e.target.value)}
            autoFocus
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={connect.isPending}>
          {t("database.connect")}
        </Button>
      </form>
    </Said>
  );
}
