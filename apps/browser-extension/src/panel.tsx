import type { BrowserAgent } from "@agenteschat/adapters/browser-device";
import { clockHour } from "@agenteschat/client/lib/format";
import {
  Alert,
  Avatar,
  Button,
  CloseButton,
  Disclosure,
  Field,
  Fill,
  GroupHeading,
  Icon,
  Input,
  Notice,
  normalizeAppearance,
  PageHeader,
  PixelSpinner,
  Row,
  SettingRow,
  SettingRows,
  Stack,
  setGaze,
  switchTheme,
  trackInput,
} from "@agenteschat/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserSky } from "./BrowserSky";
import {
  ask,
  currentTab,
  type Issue,
  type Message,
  Problem,
  type Profile,
  pairingPage,
  parsePairing,
  permissionPattern,
  suggestedPairing,
  type View,
} from "./protocol";
import { Approval, Sharing, useCandidate } from "./Sharing";
import { t } from "./words";
import "./panel.css";

const media = matchMedia("(prefers-color-scheme: dark)");
const theme = () => switchTheme(media.matches ? "dark" : "light");
theme();
media.addEventListener("change", theme);
trackInput();

export type Controls = { run: (message: Message, permission?: string) => Promise<void>; busy: boolean };

async function onDevicesPage() {
  const tab = await currentTab();
  if (!tab || tab.id === undefined || tab.pendingUrl || tab.incognito || !pairingPage(tab.url)) return;
  const [top] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const el = document.querySelector<HTMLElement>("[data-agentes-browser-pairing]");
      return el
        ? { url: location.href, text: el.dataset.agentesBrowserPairing ?? "", workspace: el.dataset.workspace ?? "" }
        : null;
    },
  });
  const result = top?.result;
  if (!result || top?.frameId !== 0 || tab.url !== result.url || !suggestedPairing(result.url, result.text)) return;
  return { pairing: result.text, workspace: result.workspace.slice(0, 100) };
}

function Pair({ run, busy }: Controls) {
  const [pairing, setPairing] = useState("");
  const [suggestion, setSuggestion] = useState<Awaited<ReturnType<typeof onDevicesPage>>>();
  const [manual, setManual] = useState(false);
  useEffect(() => {
    let n = 0;
    const read = () => {
      const turn = ++n;
      void onDevicesPage()
        .catch(() => undefined)
        .then((next) => {
          if (turn === n) {
            setSuggestion(next);
            if (next) setManual(false);
          }
        });
    };
    const again = (message: { type: string }) => {
      if (message.type === "pairing-gesture") read();
    };
    chrome.runtime.onMessage.addListener(again);
    read();
    return () => {
      n++;
      chrome.runtime.onMessage.removeListener(again);
    };
  }, []);
  const pair = parsePairing(pairing);
  const auto = suggestion && !manual ? parsePairing(suggestion.pairing) : null;
  if (auto && suggestion)
    return (
      <div className="automatic step">
        <h1>{t("pair")}</h1>
        <p>
          <strong>
            <bdi>{suggestion.workspace}</bdi>
          </strong>
          <br />
          <bdi className="site">{auto.server}</bdi>
        </p>
        <div className="actions">
          <Button
            variant="primary"
            loading={busy}
            onClick={() => void run({ type: "pair", pairing: suggestion.pairing, name: t("browser") }, auto.server)}
          >
            {t("connect")}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setManual(true)}>
            {t("manualCode")}
          </Button>
        </div>
      </div>
    );
  return (
    <>
      <h1>{t("pair")}</h1>
      <p>{t("setup")}</p>
      <form
        className="ac-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (pair) void run({ type: "pair", pairing, name: t("browser") }, pair.server);
        }}
      >
        <Field
          label={t("pairing")}
          id="pairing"
          example={pair ? <bdi>{pair.server}</bdi> : undefined}
          error={!pair && pairing.trim() ? t("code") : undefined}
        >
          <Input
            autoComplete="off"
            spellCheck={false}
            type="password"
            disabled={busy}
            placeholder={t("placeholder")}
            value={pairing}
            onChange={(e) => setPairing(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="primary" block disabled={!pair} loading={busy}>
          {t("connect")}
        </Button>
        {suggestion && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setManual(false)}>
            {t("back")}
          </Button>
        )}
      </form>
    </>
  );
}

/** Open the signed-in app. The browser device token is never put in a URL or used as an app session. */
async function openApp(server: string, orgId: string, agentId?: string) {
  const page = agentId ? `dm/agent/${encodeURIComponent(agentId)}` : "settings/devices";
  const url = `${server}/org/${encodeURIComponent(orgId)}/${page}`;
  const existing = (await chrome.tabs.query({ url: permissionPattern(server), windowType: "normal" })).find(
    (tab) => !tab.incognito && tab.url === url,
  );
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else await chrome.tabs.create({ url });
}

const clock = new Intl.DateTimeFormat(undefined, { hour: clockHour(navigator.language), minute: "2-digit" });
function Recent({ view, profile }: { view: View; profile: Profile }) {
  const steps = view.recent.filter((step) => !view.prompt || step.state !== "working");
  if (!steps.length) return null;
  return (
    <Disclosure summary={t("recent")}>
      <Stack as="ol" gap={2} className="recent">
        {steps.map((s) => {
          const failure = s.state === "working" || s.state === "done" ? null : t(s.state);
          const who = profile.agents.length > 1 ? profile.agents.find((a) => a.id === s.agentId) : null;
          return (
            <Row as="li" gap={2} key={`${s.agentId}-${s.at}-${s.action}`}>
              {s.state === "working" ? (
                <PixelSpinner size={14} label={t("working")} />
              ) : (
                <Icon name={failure ? "alert" : "check"} tone={failure ? "danger" : "ok"} size={14} />
              )}
              <Fill as="span">
                {who && (
                  <>
                    <bdi>{who.name}</bdi> ·{" "}
                  </>
                )}
                {t(s.action)}
                {failure ? ` · ${failure}` : null}
              </Fill>
              <time dateTime={new Date(s.at).toISOString()}>{clock.format(s.at)}</time>
            </Row>
          );
        })}
      </Stack>
    </Disclosure>
  );
}

function DeviceSettings({
  view,
  server,
  busy,
  run,
  back,
}: { view: View; server: string; back: () => void } & Controls) {
  const [confirm, setConfirm] = useState(false);
  const { profile, tabs } = view;
  const previous = useRef<HTMLButtonElement>(null);
  useEffect(() => previous.current?.focus(), []);
  return (
    <Stack gap={6} className="settings">
      {profile && (
        <Row>
          <Button ref={previous} variant="ghost" size="sm" icon="chevronLeft" onClick={back}>
            {t("back")}
          </Button>
        </Row>
      )}
      <PageHeader title={t("settings")} />
      {tabs.length > 0 && (
        <div>
          <GroupHeading title={t("sharing")} count={tabs.length} />
          <SettingRows>
            {tabs.map((tab) => {
              const name = profile?.agents.find((a) => a.id === tab.agentId)?.name;
              const host = new URL(tab.origin).host;
              return (
                <SettingRow
                  key={tab.handle}
                  title={<bdi>{tab.title || host}</bdi>}
                  status={
                    <>
                      <bdi>{host}</bdi> · <bdi>{name}</bdi>
                    </>
                  }
                >
                  <CloseButton
                    label={`${t("stop")} · ${tab.title || host}`}
                    disabled={busy}
                    onClick={() => void run({ type: "unshare", handle: tab.handle })}
                  />
                </SettingRow>
              );
            })}
          </SettingRows>
        </div>
      )}
      {profile && <Recent view={view} profile={profile} />}
      <SettingRows>
        {profile && <SettingRow title={<bdi>{profile.name}</bdi>} status={<bdi>{profile.workspace}</bdi>} />}
        <SettingRow title={t("server")} status={<bdi>{server}</bdi>} />
        {profile && <SettingRow title={t("manage")} onOpen={() => void openApp(server, profile.orgId)} />}
      </SettingRows>
      {confirm ? (
        <Stack gap={3}>
          <Alert tone="neutral" icon="info">
            <b>{t("disconnectTitle")}</b> {t("disconnectInfo")}
          </Alert>
          <div className="ac-acts">
            <Button variant="danger" loading={busy} onClick={() => void run({ type: "disconnect" })}>
              {t("disconnect")}
            </Button>
            <Button disabled={busy} onClick={() => setConfirm(false)}>
              {t("cancel")}
            </Button>
          </div>
        </Stack>
      ) : (
        <Row wrap>
          {profile && !profile.paused && (
            <Button icon="pause" disabled={busy} onClick={() => void run({ type: "pause", paused: true }).then(back)}>
              {t("pause")}
            </Button>
          )}
          <Button variant="ghost" icon="trash" onClick={() => setConfirm(true)}>
            {t("disconnect")}
          </Button>
        </Row>
      )}
    </Stack>
  );
}

function Scene({
  agent,
  view,
  children,
  stage,
}: {
  agent?: BrowserAgent;
  view: View;
  stage: string;
  children: ReactNode;
}) {
  const copy = useRef<HTMLDivElement>(null);
  const look = normalizeAppearance(agent?.appearance);
  const working = view.recent.some((a) => a.agentId === agent?.id && a.state === "working");
  const state = view.profile?.paused ? "sleeping" : view.prompt ? "waiting" : working ? "thinking" : "idle";
  return (
    <>
      <BrowserSky copy={copy} color={look.color ?? "sky"} paused={state === "sleeping"} stage={stage} />
      <section className="scene">
        <div className="portrait" data-gaze="">
          <Avatar
            className="face"
            kind="agent"
            name={agent?.name ?? "agentes.chat"}
            size="xl"
            state={state}
            appearance={look}
          />
        </div>
        <div className="step" key={stage} ref={copy}>
          {children}
        </div>
      </section>
    </>
  );
}

function Home({
  view,
  server,
  profile,
  busy,
  run,
  settings,
  button,
}: Controls & {
  view: View;
  server: string;
  profile: Profile;
  settings: () => void;
  button: React.RefObject<HTMLButtonElement | null>;
}) {
  const [selected, setSelected] = useState("");
  const { prompt, tabs } = view;
  const tab = useCandidate(server);
  const current = tabs.find((g) => g.tabId === tab?.tabId);
  const id = prompt?.agentId ?? current?.agentId ?? (selected || tabs[0]?.agentId);
  const agent = profile.agents.find((a) => a.id === id) ?? profile.agents[0];
  const stage = !agent
    ? "choose"
    : profile.paused
      ? "paused"
      : (prompt?.id ?? `${agent.id}-${tab?.tabId}-${tabs.length}`);
  return (
    <>
      <header>
        {!profile.paused && (prompt || tabs.length > 0) && (
          <Button
            variant="ghost"
            size="sm"
            icon="pause"
            disabled={busy}
            onClick={() => void run({ type: "pause", paused: true })}
          >
            {t("pause")}
          </Button>
        )}
        {!prompt && (
          <Button
            ref={button}
            variant="ghost"
            icon="settings"
            iconOnly
            aria-label={t("settings")}
            title={t("settings")}
            onClick={settings}
          />
        )}
      </header>
      <Scene agent={agent} view={view} stage={stage}>
        {!agent ? (
          <>
            <h1>{t("ready")}</h1>
            <p>{t("pick")}</p>
            <div className="actions">
              <Button variant="primary" onClick={() => void openApp(server, profile.orgId)}>
                {t("agent")}
              </Button>
            </div>
          </>
        ) : profile.paused ? (
          <>
            <h1>{t("inControl")}</h1>
            <p>{t("manual")}</p>
            <div className="actions">
              <Button variant="primary" loading={busy} onClick={() => void run({ type: "pause", paused: false })}>
                {t("resume")}
              </Button>
            </div>
          </>
        ) : prompt && agent.id === prompt.agentId ? (
          <Approval activeId={tab?.tabId} prompt={prompt} agent={agent} run={run} busy={busy} />
        ) : (
          <Sharing
            tab={tab}
            current={current}
            view={view}
            profile={profile}
            agent={agent}
            select={setSelected}
            busy={busy}
            run={run}
            openApp={() => void openApp(server, profile.orgId, agent.id)}
            settings={settings}
          />
        )}
      </Scene>
    </>
  );
}

function Panel() {
  const [view, setView] = useState<View>();
  const [issue, setIssue] = useState<Issue>();
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const listener = (msg: { type: string; value: View }, sender: chrome.runtime.MessageSender) => {
      if (sender.id === chrome.runtime.id && msg.type === "state") {
        setView(msg.value);
        if (!msg.value.server || msg.value.prompt) {
          setSettings(false);
          setIssue(undefined);
        }
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    void ask({ type: "view" }).then(setView, () => setIssue("offline"));
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);
  const run: Controls["run"] = async (message, url) => {
    setBusy(true);
    setIssue(undefined);
    try {
      // Request optional host access in the actual button gesture, before any asynchronous boundary.
      if (url && !(await chrome.permissions.request({ origins: [permissionPattern(url)] }))) {
        if (message.type === "decide") await ask({ ...message, allow: false });
        throw new Problem("refused");
      }
      const next = await ask(message);
      setView(next);
      if (!next.server) setSettings(false);
    } catch (error) {
      setIssue(error instanceof Problem ? error.issue : "offline");
    } finally {
      setBusy(false);
    }
  };
  const error = issue ?? view?.notice;
  const controls = { run, busy };
  const offline = error === "revoked" || error === "disconnected";
  const back = () => {
    setSettings(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  useEffect(() => {
    const leave = () => setGaze(null);
    const look = (event: PointerEvent) => {
      if (event.pointerType === "mouse") setGaze({ x: event.clientX, y: event.clientY });
    };
    window.addEventListener("pointermove", look);
    window.addEventListener("blur", leave);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", look);
      window.removeEventListener("blur", leave);
      document.documentElement.removeEventListener("pointerleave", leave);
      leave();
    };
  }, []);
  return (
    <main>
      {error && (
        <Notice
          tone={offline ? "neutral" : "danger"}
          icon={offline ? "info" : "alert"}
          action={
            (!view || view.server) && (
              <Button
                variant="ghost"
                icon="refresh"
                size="sm"
                loading={busy}
                onClick={() =>
                  view
                    ? void run({ type: "refresh" }, error === "access" ? view.server : undefined)
                    : void run({ type: "view" })
                }
              >
                {t("refresh")}
              </Button>
            )
          }
        >
          {t(error)}
        </Notice>
      )}
      {!view || (view.server && !view.profile && !error) ? (
        !error && <PixelSpinner />
      ) : !view.server ? (
        <Scene view={view} stage="pair">
          <Pair {...controls} />
        </Scene>
      ) : settings || !view.profile ? (
        <DeviceSettings {...controls} view={view} server={view.server} back={back} />
      ) : (
        <Home
          {...controls}
          view={view}
          profile={view.profile}
          server={view.server}
          button={button}
          settings={() => setSettings(true)}
        />
      )}
    </main>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Panel />);
