import { Icon, InfoHint } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";

/**
 * How the team's right hand works (ADR 0137): one agent, each person's own conversation with it. Its card, its page and
 * the phone's profile say the same lines. `ai`: the line on which AI it thinks with, left out where an AI picker is.
 */
export function RightHandFacts({ ai = true }: { ai?: boolean }) {
  const { t } = useTranslation();
  const acts = t("rightHand.profile.permissions");
  return (
    <ul className="rh-facts">
      <li className="ac-iconline">
        <Icon name="person" size={16} tone="muted" />
        <span className="ac-hintline">
          {acts}
          <InfoHint name={t("common.about", { label: acts })}>{t("rightHand.profile.apps")}</InfoHint>
        </span>
      </li>
      <li className="ac-iconline">
        <Icon name="lock" size={16} tone="muted" />
        {t("rightHand.profile.private")}
      </li>
      {ai && (
        <li className="ac-iconline">
          <Icon name="bulb" size={16} tone="muted" />
          {t("rightHand.profile.thinks")}
        </li>
      )}
      <li className="ac-iconline">
        <Icon name="message" size={16} tone="muted" />
        {t("rightHand.profile.channels")}
      </li>
    </ul>
  );
}
