import { type Agent, useComputer, useSetAgentOwnMcp } from "@agenteschat/client";
import {
  ownMcpKeyChoices,
  ownMcpLocked,
  ownMcpPicks,
  ownMcpServerLine,
  ownMcpServerLocked,
  ownMcpStatus,
} from "@agenteschat/client/lib/computer";
import { errorText } from "@agenteschat/client/lib/errors";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { useTranslation } from "react-i18next";
import { GroupedHeader, GroupedList, GroupedRow, useToast } from "@/ui";
import { useOrgId } from "../shared/hooks";
import { pickOne } from "../shared/PickerSheet";
import { errorHaptic } from "../shared/parts";

/**
 * The web's "Usar seus servidores MCP" on the phone, saved at once. On a computer that reports its servers (runner
 * protocol 100), one row per server and its Vault keys: whoever connected it turns one on or adds a key, anyone who
 * manages the agent turns them off. On an older one, every server or none. Blocked now, the line under it says why.
 */
export function OwnMcpSection({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const toast = useToast();
  const orgId = useOrgId();
  const pc = useComputer(orgId, agent.id);
  const set = useSetAgentOwnMcp(orgId, agent.id);
  const value = pc.data?.ownMcp;
  const target = pc.data?.target;
  if (!value || target?.kind !== "machine") return null;
  const machine = target.name;
  const title = t("agentPage.computer.ownMcp.title");
  const failed = (err: unknown) => {
    errorHaptic();
    toast({ title: errorText(t, err), icon: "x" });
  };
  const header = <GroupedHeader>{t("computer.title", agentGrammar(agent.name))}</GroupedHeader>;
  if (!value.servers) {
    return (
      <>
        {header}
        <GroupedList>
          <GroupedRow
            icon="plug"
            label={title}
            labelLines={2}
            hint={{
              name: t("common.about", { label: title }),
              text: t("agentPage.computer.ownMcp.hint", { machine, name: agent.name }),
            }}
            {...(value.blocked
              ? { sub: t(`agentPage.computer.ownMcp.blocked.${value.blocked}`, { machine }), subLines: 3 }
              : {})}
            toggle={value.on}
            disabled={set.isPending || ownMcpLocked(value)}
            onPress={() => set.mutate(!value.on, { onError: failed })}
          />
        </GroupedList>
      </>
    );
  }
  const servers = value.servers;
  const save = (name: string, change: { on?: boolean; keys?: string[] }) =>
    set.mutate({ servers: ownMcpPicks(servers, name, change) }, { onError: failed });
  const sub = ownMcpStatus(t, value, machine);
  const keysTitle = t("agentPage.computer.ownMcp.keys.title");
  return (
    <>
      {header}
      <GroupedList>
        <GroupedRow
          icon="plug"
          label={title}
          labelLines={2}
          hint={{
            name: t("common.about", { label: title }),
            text: t("agentPage.computer.ownMcp.hintPick", { machine, name: agent.name }),
          }}
          {...(sub ? { sub, subLines: 4 } : {})}
        />
        {servers.flatMap((server) => {
          const rows = [
            <GroupedRow
              key={server.name}
              label={server.name}
              sub={ownMcpServerLine(t, server)}
              subLines={2}
              toggle={server.on}
              disabled={set.isPending || ownMcpServerLocked(value, server)}
              onPress={() => save(server.name, { on: !server.on })}
            />,
          ];
          if (!server.on || server.type !== "stdio") return rows;
          for (const k of server.keys) {
            rows.push(
              <GroupedRow
                key={`${server.name}:${k}`}
                depth={1}
                label={k}
                sub={keysTitle}
                disabled={set.isPending}
                remove={{
                  label: t("agentPage.computer.ownMcp.keys.remove", { name: k }),
                  onPress: () => save(server.name, { keys: server.keys.filter((x) => x !== k) }),
                }}
              />,
            );
          }
          const choices = ownMcpKeyChoices(value, server);
          if (choices.length > 0) {
            rows.push(
              <GroupedRow
                key={`${server.name}:add`}
                depth={1}
                accent
                label={t("agentPage.computer.ownMcp.keys.add")}
                hint={{ name: t("common.about", { label: keysTitle }), text: t("agentPage.computer.ownMcp.keys.hint") }}
                disabled={set.isPending}
                onPress={() =>
                  void pickOne({ title: keysTitle, options: choices.map((k) => ({ key: k, label: k })) }).then(
                    (k) => k && save(server.name, { keys: [...server.keys, k] }),
                  )
                }
              />,
            );
          } else if (value.canAdd && value.vaultKeys?.length === 0 && server.keys.length === 0) {
            rows.push(
              <GroupedRow
                key={`${server.name}:none`}
                depth={1}
                faint
                label={keysTitle}
                sub={t("agentPage.computer.ownMcp.keys.none", { name: agent.name })}
                subLines={3}
              />,
            );
          } else if (value.canAdd && value.vaultKeys === null) {
            rows.push(
              <GroupedRow
                key={`${server.name}:vault`}
                depth={1}
                faint
                label={keysTitle}
                sub={t("agentPage.computer.ownMcp.keys.vaultOff")}
                subLines={3}
              />,
            );
          }
          return rows;
        })}
      </GroupedList>
    </>
  );
}
