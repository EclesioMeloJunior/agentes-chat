import { useAuthConfig } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { LocalOnlyNote } from "@/components/ThisMac";

/**
 * Where people invite, on a server only its own computer opens (`auth-config.localOnly`): its links, e-mailed or
 * copied, open for nobody else, said before anyone sends one. Nothing on any other server.
 */
export function LocalOnlyInvites() {
  const { t } = useTranslation();
  if (!useAuthConfig().data?.localOnly) return null;
  return <LocalOnlyNote text={t("invites.localOnly")} how={t("invites.localOnlyHow")} />;
}
