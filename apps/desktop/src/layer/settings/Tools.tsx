import {
  CLI_GIT_MISSING,
  CLI_INSTALL_PROTOCOL,
  type CliInstall,
  type InstallableCli,
  isInstallableCli,
  type RunnerExecutorInfo,
  type RunnerTools,
} from "@agenteschat/adapters/machine-protocol";
import type { ControlStatus } from "@agenteschat/adapters/runner-control";
import { CLI_INSTALL_POLL_MS, GIT_FOR_WINDOWS_URL } from "@agenteschat/client/lib/machines";
import {
  Button,
  Dialog,
  DialogFooter,
  Disclosure,
  InfoHint,
  MenuItem,
  MoreMenu,
  ProviderLogo,
  Section,
  SettingRow,
  Switch,
} from "@agenteschat/ui";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHost, useSnapshot, useStore } from "../../app";
import { type Home, orgName, pairedHomes } from "../../control/store";
import { CLI_INSTALL, toolsHere } from "../../control/this-mac";
import { usePending } from "../../hooks";
import { OrgTile } from "../../ui/bits";
import { hintFor } from "../../ui/settings";
import { useToast } from "../../ui/Toast";
import { ToolAccounts } from "./Accounts";

type Cli = "claude" | "codex" | "cursor" | "opencode" | "grok" | "antigravity" | "devin";

/** The coding programs agents think with, each with a switch of its own. */
const CLIS: { tool: Cli; kind: string }[] = [
  { tool: "claude", kind: "claude_code" },
  { tool: "codex", kind: "codex" },
  { tool: "cursor", kind: "cursor" },
  { tool: "opencode", kind: "opencode" },
  { tool: "grok", kind: "grok" },
  { tool: "antigravity", kind: "antigravity" },
  { tool: "devin", kind: "devin" },
];

/** A program's switch; one a runner stored no switch for follows Codex's, as the runner and the server read it. */
export const cliOn = (tools: RunnerTools, tool: Cli) => (tools[tool] ?? tools.codex) === true;

/**
 * Folders and tools › Tools: the browser, Commands and the coding programs. The coding programs and the browser are
 * for the whole computer: every organization gets the same switch. Commands are each organization's own, since they
 * reach everything the person can on this computer, which their row says in sight. Each program's state is words in
 * its row's line (never a pill), with the install or the check where it isn't working.
 */
export function Tools() {
  const { t } = useTranslation();
  const host = useHost();
  const store = useStore();
  const snap = useSnapshot();
  const toast = useToast();
  const homes = pairedHomes(snap);
  const { tools } = toolsHere(homes);
  const executors: ControlStatus["executors"] = homes.find((h) => h.status)?.status?.executors ?? {};
  // Turning Commands on asks first, every time: what they reach is said once more before it happens.
  const [asking, setAsking] = useState<Home | null>(null);

  // One change at a time: its switch, and the others, wait for it.
  const [pending, run] = usePending<string>();
  const set = (tool: keyof RunnerTools, on: boolean) =>
    run(tool, async () => {
      try {
        await store.requestAll({ type: "tools.set", tool, on });
      } catch {
        toast(t("desktop.common.error"), "alert");
      }
    });
  const setCommands = (home: Home, on: boolean) =>
    run(`commands:${home.homeId}`, async () => {
      try {
        await store.request(home.homeId, { type: "tools.set", tool: "commands", on });
        if (on) toast(t("desktop.prefs.tools.commandsOn"), "code");
      } catch {
        toast(t("desktop.common.error"), "alert");
      }
      setAsking(null);
    });
  const flipCommands = (home: Home, on: boolean) => (on ? setAsking(home) : void setCommands(home, false));
  // Each organization's runner keeps its own list: all look again, so each server hears of the install too.
  const checkAgain = (cli: Cli, name: string, command: boolean) =>
    run(`check:${cli}`, async () => {
      // An older runner doesn't know the request: its status is still read again.
      await Promise.allSettled(homes.map((h) => store.request(h.homeId, { type: "executors.check" })));
      await Promise.all(homes.map((h) => store.refresh(h.homeId)));
      const found = pairedHomes(store.getSnapshot()).some((h) => h.status?.executors?.[cli]);
      if (!found)
        toast(t(command ? "desktop.tools.stillMissing" : "desktop.tools.notFoundYet", { tool: name }), "alert");
    });

  // The vendor's own installer, run by this computer's agentes.chat for the person here; once it ends, every
  // organization's runner looks again, so each server hears of it.
  const [installs, setInstalls] = useState<Partial<Record<Cli, CliInstall | null>>>({});
  const installHome = homes.find((h) => (h.status?.protocol ?? 0) >= CLI_INSTALL_PROTOCOL);
  const install = (cli: InstallableCli) =>
    run(`install:${cli}`, async () => {
      if (!installHome) return;
      try {
        let { install: now } = await store.request(installHome.homeId, {
          type: "cli.install",
          action: "start",
          tool: cli,
        });
        setInstalls((m) => ({ ...m, [cli]: now }));
        while (now?.state === "running") {
          await new Promise((done) => setTimeout(done, CLI_INSTALL_POLL_MS));
          ({ install: now } = await store.request(installHome.homeId, {
            type: "cli.install",
            action: "status",
            tool: cli,
          }));
          setInstalls((m) => ({ ...m, [cli]: now }));
        }
        await Promise.allSettled(homes.map((h) => store.request(h.homeId, { type: "executors.check" })));
        await Promise.all(homes.map((h) => store.refresh(h.homeId)));
      } catch {
        toast(t("desktop.common.error"), "alert");
      }
    });

  /** A program's state in words, in the waiting colour when it needs someone. */
  const exec = (info: RunnerExecutorInfo | undefined, broken: boolean): ReactNode =>
    broken ? (
      <span className="dk-state-waiting">{t("desktop.tools.cantStartChip")}</span>
    ) : !info ? (
      t("desktop.settings.access.notHere")
    ) : info.loggedIn === false ? (
      <span className="dk-state-waiting">{t("desktop.tools.loggedOut")}</span>
    ) : (
      t("desktop.prefs.tools.connected")
    );

  /** What a program's row says and offers, whether its program is here or not. */
  const cliFacts = ({ tool: cli }: (typeof CLIS)[number]) => {
    const info = executors[cli];
    const said = executors.broken?.[cli];
    const name = t(`desktop.tools.${cli}Name`);
    const installable = isInstallableCli(cli) && !(cli === "codex" && host.platform === "windows") && installHome;
    // No Devin on Windows yet (ADR 0253): its row says why in place of an install line.
    const devinOff = cli === "devin" && host.platform === "windows";
    const command =
      !installable && cli in CLI_INSTALL && !(cli === "antigravity" && host.platform === "windows") && !devinOff
        ? CLI_INSTALL[cli as keyof typeof CLI_INSTALL]
        : undefined;
    const ran = installs[cli];
    const gitMissing =
      (ran?.state === "failed" && ran.cause === "git_missing") || (said === CLI_GIT_MISSING && ran?.state !== "failed");
    const note = devinOff
      ? t("desktop.tools.devinWindows")
      : gitMissing
        ? t("desktop.tools.gitMissing", { tool: name })
        : ran?.state === "running"
          ? t("desktop.tools.installing", { tool: name })
          : ran?.state === "failed"
            ? ran.cause === "still_missing"
              ? t("desktop.tools.installedNotFound", { tool: name })
              : t("desktop.tools.installFailed", { message: ran.message ?? "" })
            : said
              ? t("desktop.tools.cantStart", { message: said })
              : null;
    return { cli, info, said, name, installable, devinOff, command, gitMissing, note };
  };
  const copyCommand = (command: string) =>
    void navigator.clipboard
      .writeText(command)
      .then(() => toast(t("desktop.common.copied"), "copy"))
      .catch(() => toast(t("desktop.common.error"), "alert"));

  const cliRow = (program: (typeof CLIS)[number]) => {
    const { cli, info, said, name, installable, devinOff, command, gitMissing, note } = cliFacts(program);
    return (
      <SettingRow
        key={cli}
        lead={<ProviderLogo id={program.kind} size="sm" off={!info} />}
        htmlFor={`tool-${cli}`}
        title={name}
        hint={hintFor(t, name, t(`desktop.tools.${cli}Desc`))}
        status={note ?? exec(info, Boolean(said))}
      >
        {gitMissing && (
          <Button size="sm" icon="external" onClick={() => void host.openExternal(GIT_FOR_WINDOWS_URL).catch(() => {})}>
            {t("desktop.tools.getGit")}
          </Button>
        )}
        {!info && installable && !said && !devinOff && (
          <Button
            size="sm"
            loading={pending === `install:${cli}`}
            disabled={pending !== null}
            // `installable` holds only for a program its installer knows.
            onClick={() => void install(cli as InstallableCli)}
          >
            {t("desktop.tools.install")}
          </Button>
        )}
        {!info && command && (
          <MoreMenu label={t("desktop.common.moreFor", { name })}>
            <MenuItem icon="copy" onSelect={() => copyCommand(command)}>
              {t("desktop.tools.copyInstall")}
            </MenuItem>
          </MoreMenu>
        )}
        {/* An installed program that can't start is looked at again on its own row. */}
        {info && said && (
          <Button
            size="sm"
            loading={pending === `check:${cli}`}
            disabled={homes.length === 0 || pending !== null}
            onClick={() => void checkAgain(cli, name, false)}
          >
            {t("desktop.tools.checkAgain")}
          </Button>
        )}
        {/* On or off whether or not its program is here yet: one installed later then works (ADR 0165). */}
        <Switch
          id={`tool-${cli}`}
          checked={cliOn(tools, cli)}
          disabled={homes.length === 0 || pending !== null}
          onCheckedChange={(on) => void set(cli, on)}
        />
      </SettingRow>
    );
  };
  // The programs not on this computer fold into one line, with one Check again for all of them.
  const here = CLIS.filter((p) => executors[p.tool]);
  const away = CLIS.filter((p) => !executors[p.tool]);
  const checkLabel = t("desktop.tools.checkAgain");
  const checkAway = () =>
    run("check:away", async () => {
      await Promise.allSettled(homes.map((h) => store.request(h.homeId, { type: "executors.check" })));
      await Promise.all(homes.map((h) => store.refresh(h.homeId)));
    });

  const commandsSwitch = (home: Home, id: string) => (
    <Switch
      id={id}
      checked={home.access?.tools.commands === true}
      disabled={!home.access || pending !== null}
      onCheckedChange={(on) => flipCommands(home, on)}
    />
  );
  // One organization: its switch on the Commands row itself. Several: a row of their own each.
  const only = homes.length === 1 ? homes[0] : undefined;

  return (
    <>
      <Section title={t("desktop.settings.access.tools")}>
        <SettingRow
          htmlFor="tool-browser"
          title={t("desktop.tools.browserName")}
          hint={hintFor(
            t,
            t("desktop.tools.browserName"),
            t("common.joinSentences", { a: t("desktop.tools.browserDesc"), b: t("desktop.tools.browserLogins") }),
          )}
        >
          <Switch
            id="tool-browser"
            checked={tools.browser === true}
            disabled={homes.length === 0 || pending !== null}
            onCheckedChange={(on) => void set("browser", on)}
          />
        </SettingRow>
        <SettingRow
          htmlFor="tool-commands"
          title={t("desktop.tools.commandsName")}
          hint={hintFor(t, t("desktop.tools.commandsName"), t("desktop.tools.commandsAbout"))}
          status={t("desktop.settings.access.commandsDesc")}
          under={
            !only && (
              <div className="dk-under-rows">
                {homes.map((h) => (
                  <SettingRow
                    key={h.homeId}
                    lead={<OrgTile logo={h.logo} />}
                    htmlFor={`tool-commands-${h.homeId}`}
                    title={orgName(h)}
                  >
                    {commandsSwitch(h, `tool-commands-${h.homeId}`)}
                  </SettingRow>
                ))}
              </div>
            )
          }
        >
          {only && commandsSwitch(only, "tool-commands")}
        </SettingRow>
        {here.map(cliRow)}
        {away.length > 0 && (
          <Disclosure summary={t("desktop.settings.access.notHere")}>
            {away.map(cliRow)}
            <span className="dk-checkline">
              <Button
                size="sm"
                loading={pending === "check:away"}
                disabled={homes.length === 0 || pending !== null}
                onClick={() => void checkAway()}
              >
                {checkLabel}
              </Button>
              <InfoHint name={t("common.about", { label: checkLabel })}>
                {t(host.platform === "windows" ? "desktop.tools.lookPathWindows" : "desktop.tools.lookPath")}
              </InfoHint>
            </span>
          </Disclosure>
        )}
      </Section>

      <ToolAccounts homes={homes} executors={executors} />

      <Dialog
        open={!!asking}
        onOpenChange={(open) => !open && pending === null && setAsking(null)}
        title={t("desktop.tools.commandsAsk", { org: asking ? orgName(asking) : "" })}
        description={t("desktop.tools.commandsReach")}
        size="sm"
      >
        <DialogFooter bar>
          <Button disabled={pending !== null} onClick={() => setAsking(null)}>
            {t("desktop.common.cancel")}
          </Button>
          <Button variant="primary" loading={pending !== null} onClick={() => asking && void setCommands(asking, true)}>
            {t("desktop.tools.commandsTurnOn")}
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
