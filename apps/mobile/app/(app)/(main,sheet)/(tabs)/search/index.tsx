import { SectionRoot } from "@/features/dock/SectionBar";
import { useTabRootShown } from "@/features/launch/tab-root";
import { SearchScreen } from "@/features/search/SearchScreen";

/** Buscar: conversations, messages and files. Drawn once shown or once the app has launched (`useTabRootShown`). */
export default function SearchTab() {
  const shown = useTabRootShown();
  return shown ? (
    <SectionRoot section="search">
      <SearchScreen />
    </SectionRoot>
  ) : null;
}
