import { useTabRootShown } from "@/features/launch/tab-root";
import { SearchScreen } from "@/features/search/SearchScreen";

/** Buscar: conversations, messages and files. Drawn once shown or once the app has launched (`useTabRootShown`). */
export default function SearchTab() {
  return useTabRootShown() ? <SearchScreen /> : null;
}
