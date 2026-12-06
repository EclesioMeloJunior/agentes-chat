import { ActivityScreen } from "@/features/activity/ActivityScreen";
import { useDocked } from "@/features/dock/here";
import { SectionRoot } from "@/features/dock/SectionBar";
import { useTabRootShown } from "@/features/launch/tab-root";

/**
 * Inbox (deep link `agenteschat://activity`).
 * Drawn once shown or once the app has launched (`useTabRootShown`); on the iPhone's toolbar only once shown, the
 * Inbox sheet drawing its screen there.
 */
export default function ActivityTab() {
  const docked = useDocked();
  const shown = useTabRootShown(!docked);
  return shown ? (
    <SectionRoot section="activity">
      <ActivityScreen />
    </SectionRoot>
  ) : null;
}
