import { ChatsScreen } from "@/features/chats/ChatsScreen";
import { SectionRoot } from "@/features/dock/SectionBar";

/** Conversas (the home: `/`). */
export default function ChatsTab() {
  return (
    <SectionRoot section="chats">
      <ChatsScreen />
    </SectionRoot>
  );
}
