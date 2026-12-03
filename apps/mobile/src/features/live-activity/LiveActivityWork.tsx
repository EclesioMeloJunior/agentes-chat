import { useApi } from "@agenteschat/client";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AfterLaunch } from "../launch/after-launch";
import { useDirectory } from "../shared/hooks";
import { agentLook } from "../shared/logic";

/**
 * The agents' Live Activity's work in the signed-in app (ADR 0210): registration with the server and the faces it
 * reads. A leaf of its own: the directory's changes redraw nothing else. It starts once the app is in view
 * (`AfterLaunch`): the first screen goes first, and an activity already on the Lock Screen keeps going meanwhile.
 */
export function LiveActivityWork() {
  return (
    <AfterLaunch>
      <LiveActivityRegistration />
    </AfterLaunch>
  );
}

/**
 * Required where it starts, not imported: the iPhone's module brings expo-widgets, the activity's layout (handed to the
 * system as it loads, `createLiveActivity`) and the faces' drawing, none of which a launch needs before its first
 * screen.
 */
const liveActivity = () => require("./useLiveActivity") as typeof import("./useLiveActivity");

function LiveActivityRegistration() {
  const api = useApi();
  const { i18n } = useTranslation();
  const dir = useDirectory();
  const agents = useMemo(() => dir.agents.map((agent) => ({ id: agent.id, look: agentLook(agent) })), [dir.agents]);
  const { useLiveActivity } = liveActivity();
  useLiveActivity(api, i18n.language, agents);
  return null;
}
