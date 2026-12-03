import type { RecentPlace } from "@agenteschat/client";
import type { IconName } from "@agenteschat/ui";

/** A place with nobody's face to show (a channel whose last line is an app's) shows its kind. */
export const RECENT_ICON: Record<RecentPlace["kind"], IconName> = {
  channel: "channel",
  dm: "message",
  thread: "thread",
  task: "issue",
  file: "file",
  code: "code",
};
