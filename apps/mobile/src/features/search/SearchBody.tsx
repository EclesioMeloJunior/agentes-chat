import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { SectionHeader } from "@/ui";
import { ConversationRowView } from "../chats/ConversationRowView";
import { kindOf } from "../chats/logic";
import { RecentPlaceRow } from "../chats/RecentPlaceRow";
import type { SearchModel } from "./model";
import { FilterChips, FilteredResults, FilterWords, OperatorPicker, RecentSearches } from "./SearchFilters";
import { SearchResults } from "./SearchResults";

/** Places the empty search lists ("Onde você esteve"), or conversations from a server without them. */
const RECENT = 6;

/**
 * What the search shows under its field: the chips of the typed operators, the picker while one is typed, the
 * results grouped with their counts (by channel and sorted when there are chips); with nothing typed, the recent
 * searches, the filters in words (De, Em, Com arquivo, Data: each starts its operator) and where I was on any device
 * (`GET …/recents`; an older server: the recent conversations).
 */
export function SearchBody({ model }: { model: SearchModel }) {
  const { t } = useTranslation();
  return (
    <>
      {model.chips.length > 0 ? <FilterChips chips={model.chips} onRemove={model.removeChip} /> : null}
      {model.typing ? (
        <OperatorPicker
          text={model.q}
          directory={model.directory}
          words={model.searchingWords}
          onPick={model.pickOperator}
        />
      ) : model.chips.length > 0 ? (
        <FilteredResults
          chips={model.chips}
          text={model.text}
          directory={model.directory}
          sort={model.sort}
          onSort={model.setSort}
          onClear={() => model.setChips([])}
          onOpen={model.remember}
        />
      ) : model.hasWords ? (
        <SearchResults q={model.text} onClear={model.clearWords} />
      ) : (
        <View>
          <RecentSearches recent={model.recent} onPick={model.pickRecent} onClear={model.clearRecent} />
          <FilterWords onPick={model.startOp} />
          {model.places.data && model.places.data.length > 0 ? (
            <View>
              <SectionHeader title={t("recents.palette")} />
              {model.places.data.slice(0, RECENT).map((p, i) => (
                <RecentPlaceRow key={`${p.channelId}:${p.threadId ?? ""}`} place={p} divider={i > 0} />
              ))}
            </View>
          ) : model.places.isLoading ? null : model.list.rows.length > 0 ? (
            <View>
              <SectionHeader title={t("mobile.find.conversations")} />
              {model.list.rows
                .filter((r) => kindOf(r) !== "threads")
                .slice(0, RECENT)
                .map((r, i) => (
                  <ConversationRowView key={r.key} row={r} divider={i > 0} live={false} />
                ))}
            </View>
          ) : null}
        </View>
      )}
    </>
  );
}
