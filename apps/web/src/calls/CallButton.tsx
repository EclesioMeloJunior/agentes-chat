import { Button } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { useCallState, useCalls } from "./CallProvider";
import { useOpenCall } from "./conversation";

/** The header's call glyph: starts or joins the conversation's call; pressed while this tab is in it (opens it). */
export function CallButton({ channelId, name }: { channelId: string; name?: string }) {
  const { t } = useTranslation();
  const calls = useCalls();
  const openCall = useOpenCall();
  const here = useCallState((s) => s.channelId === channelId && (s.callId !== null || s.status === "connecting"));
  if (!calls?.available) return null;
  const label = here ? t("call.expand") : name ? t("call.callName", { name }) : t("call.start");
  return (
    <Button
      size="sm"
      variant="ghost"
      iconOnly
      icon={"call"}
      className="channel__icon"
      aria-label={label}
      title={label}
      aria-pressed={here}
      onClick={() => {
        openCall(channelId);
        if (!here) void calls.start(channelId);
      }}
    />
  );
}
