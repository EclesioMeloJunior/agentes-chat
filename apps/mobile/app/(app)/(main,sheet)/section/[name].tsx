import { useLocalSearchParams } from "expo-router";
import { ActivityScreen } from "@/features/activity/ActivityScreen";
import { AgentsScreen } from "@/features/agents/AgentsScreen";
import { AppStoreScreen } from "@/features/connectors/AppStoreScreen";
import { ConnectorsScreen } from "@/features/connectors/ConnectorsScreen";
import { isSheetSection, type SheetSection } from "@/features/dock/logic";
import { SheetRoot } from "@/features/dock/SectionSheet";
import { DriveScreen } from "@/features/drive/DriveScreen";
import { MembersPage } from "@/features/members/MembersPage";
import { isSafeId } from "@/features/shared/logic";
import { LandOn } from "@/ui/navigation";

/**
 * A section in a sheet over Chats (`/(sheet)/section/<name>`: Drive, Agents, Inbox and the app store, from the iPhone's
 * toolbar menu, Members and Apps): the screen its tab root draws (the members' page, Apps' and the app store's screens
 * for those, as Settings and You open them), without the toolbar, under its tab root's bar (`useSectionOptions`), the
 * sheet's close on its leading side while it is the sheet's first screen (`SheetRoot`). Everything it opens is pushed inside the sheet; a conversation opens under it (`placeOf`). The Drive's
 * `?artifact=<id>` outlines that item, as its tab's root does. A name it doesn't know lands on Chats.
 */
export default function SectionRoute() {
  const { name, artifact } = useLocalSearchParams<{ name?: string; artifact?: string }>();
  if (!isSheetSection(name)) return <LandOn href="/" />;
  return (
    <SheetRoot>
      <Section key={name} name={name} artifact={isSafeId(artifact) ? artifact : null} />
    </SheetRoot>
  );
}

function Section({ name, artifact }: { name: SheetSection; artifact: string | null }) {
  if (name === "drive") return <DriveScreen highlightId={artifact} />;
  if (name === "agents") return <AgentsScreen />;
  if (name === "activity") return <ActivityScreen />;
  if (name === "members") return <MembersPage />;
  if (name === "store") return <AppStoreScreen />;
  return <ConnectorsScreen />;
}
