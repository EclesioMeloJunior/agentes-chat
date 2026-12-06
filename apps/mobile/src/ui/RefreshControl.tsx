import { useContext } from "react";
import { type RefreshControlProps, RefreshControl as SystemRefreshControl } from "react-native";
import { InSectionSheet } from "./inSectionSheet";

/**
 * The pull to refresh every list of the app takes, never React Native's own: the system's, except inside a section
 * sheet (`InSectionSheet`), which has none. There a drag down from the top of a list is the sheet's, as in the system's
 * sheets: the sheet follows the finger and closes. iOS gives that pull to the scroll view's refresh control first (React
 * Native sets it as the scroll view's `refreshControl`), so with one the list reloaded and the sheet moved only from its
 * bar. What a sheet shows is read as it opens (a list past its `staleTime` reads again as it mounts) and follows the
 * workspace's live events.
 */
export function RefreshControl(props: RefreshControlProps) {
  const inSheet = useContext(InSectionSheet);
  // Android's scroll view hands its refresh control the list to wrap (`children`); no section sheet is drawn there.
  if (inSheet) return props.children ?? null;
  return <SystemRefreshControl {...props} />;
}
