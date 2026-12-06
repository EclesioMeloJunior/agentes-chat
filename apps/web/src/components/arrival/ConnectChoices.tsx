import { joinNames } from "@agenteschat/client/lib/format";
import { type AiChoice, PLAN_CHOICES, type PlanChoice, planLabel, planMark } from "@agenteschat/client/lib/no-ai";
import { Icon, type OptionLinkItem, OptionLinks, ProviderLogo, ProviderStack } from "@agenteschat/ui";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

/** The two plans most people have, on top; OpenCode's free models last, as the way in without a plan. */
const FIRST: readonly PlanChoice[] = ["claude", "chatgpt"];
const FREE: PlanChoice = "zen";
const OTHERS = PLAN_CHOICES.filter((c) => !FIRST.includes(c) && c !== FREE);
/** The other plans' row leads with three of their makers, overlapping. */
const OTHERS_SHOWN = 3;

/**
 * Which AI (ADR 0160): one row each, its maker's mark and name on one line, no description. The only line under a
 * name is a fact that changes the pick: the plan doesn't run on that computer's system. A pick opens that plan's own
 * steps (`PlanPanel`, `KeyPanel`), unchanged.
 */
export function ConnectChoices({
  onPick,
  dims,
  mayAddKey,
  offSystem,
}: {
  onPick: (choice: AiChoice) => void;
  /** A plan that can't sign in now: its mark dims, and its steps say why. */
  dims: (choice: PlanChoice) => boolean;
  /** The computer's system where a plan doesn't run there (`planOffSystem`): its row says so before it is picked. */
  offSystem?: (choice: PlanChoice) => string | null;
  mayAddKey: boolean;
}) {
  const { t } = useTranslation();
  const [others, setOthers] = useState(false);
  const row = (choice: AiChoice, leading: ReactNode, title: string, description?: string): OptionLinkItem => ({
    value: choice,
    leading,
    title,
    ...(description ? { description } : {}),
    onSelect: () => onPick(choice),
  });
  const off = (c: PlanChoice) => offSystem?.(c) ?? null;
  const plan = (c: PlanChoice) => {
    const system = off(c);
    return row(
      c,
      <ProviderLogo id={planMark(c)} size="xs" off={dims(c)} />,
      planLabel(t, c),
      system ? t("connectAi.offSystem", { system }) : undefined,
    );
  };
  const offOthers = OTHERS.filter((c) => off(c));
  const more: OptionLinkItem = {
    value: "others",
    leading: <ProviderStack ids={OTHERS.slice(0, OTHERS_SHOWN).map(planMark)} />,
    title: t("arrival.connect.others"),
    ...(offOthers.length > 0
      ? {
          description: t("connectAi.offSystemSome", {
            count: offOthers.length,
            names: joinNames(
              offOthers.map((c) => planLabel(t, c)),
              t,
            ),
            system: off(offOthers[0] as PlanChoice),
          }),
        }
      : {}),
    end: "chevronDown",
    button: { "aria-expanded": false },
    onSelect: () => setOthers(true),
  };
  return (
    <OptionLinks
      flat
      className="arrival-opts"
      options={[
        ...FIRST.map(plan),
        ...(others ? OTHERS.map(plan) : [more]),
        ...(mayAddKey ? [row("key", <Icon name="key" size={20} />, t("connectAi.key.title"))] : []),
        row(FREE, <ProviderLogo id={planMark(FREE)} size="xs" off={dims(FREE)} />, t("arrival.connect.free")),
      ]}
    />
  );
}
