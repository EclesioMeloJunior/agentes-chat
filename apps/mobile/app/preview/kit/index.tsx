import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTour } from "@/features/preview/tour";
import {
  GroupedList,
  GroupedRow,
  LargeTitleScreen,
  ListRow,
  SCREEN_X,
  SearchField,
  SectionHeader,
  Segmented,
  Sheet,
} from "@/ui";
import { router } from "@/ui/navigation";
import { useTheme } from "@/ui/theme";

/** Rows that stand for conversations: a face's place, a name, the last words, a time. */
const ROWS = [
  { name: "Atlas", words: "Terminei o relatório de vendas de novembro", time: "09:41", unread: true, tone: "#5b6cf0" },
  { name: "Marketing", words: "Ada: subi as peças novas no Drive", time: "ontem", unread: false, tone: "#e0614b" },
  { name: "Theo", words: "Posso publicar a página de preços?", time: "sex", unread: true, tone: "#2f9e6e" },
];

/**
 * Measuring builds only: a tab root of the kit, under its large title: the segmented choice, the search field, a
 * section header, conversation rows and a grouped list, as the app's own pieces draw them. It walks itself: the top,
 * then a page pushed over it (`controls`), then a conversation's foot (`chat`).
 *
 * `?header=<variant>` (`agenteschat://preview/kit?header=menu`): no walk of its own; it pushes the conversation bar's
 * review (`header`) over itself, so that page has the system's back button, half of what centres its title. A link
 * straight to that page opens it alone in its stack, with no back button. `?page=<page>` (`?page=me`) does the same
 * for another page of the kit, with its own walk: You (`me`), as pushed from a tab root's mark. Its `v`, `ms` and
 * `only` go with it (`?page=dock&v=sky&ms=25000&only=end,under`). With `&sheet=1` a sheet of the app's (`Sheet`:
 * TrueSheet, its list handed to it) opens and closes first, as one does in a day's use before You is opened, and the
 * page is pushed once it is gone.
 */
export default function PreviewKitRoot() {
  const { colors } = useTheme();
  const [view, setView] = useState("all");
  const [q, setQ] = useState("");
  const [on, setOn] = useState(true);
  const { header, page, v, ms, only, sheet } = useLocalSearchParams<{
    header?: string;
    page?: string;
    v?: string;
    ms?: string;
    only?: string;
    sheet?: string;
  }>();
  // Pushed at once, or once the sheet opened first has gone.
  const [ready, setReady] = useState(!sheet);
  useTour(
    header || page
      ? []
      : [
          { name: "kit-root", ms: 3000 },
          { name: "kit-controls", ms: 4500, run: () => router.push("/preview/kit/controls" as never) },
          { name: "kit-chat", ms: 4500, run: () => router.push("/preview/kit/chat" as never) },
          { name: "done", ms: 0 },
        ],
  );
  useEffect(() => {
    const query = [v ? `v=${v}` : "", ms ? `ms=${ms}` : "", only ? `only=${only}` : ""].filter(Boolean).join("&");
    const over = header ? `header?v=${header}` : page ? `${page}${query ? `?${query}` : ""}` : null;
    if (!over || !ready) return;
    const timer = setTimeout(() => router.push(`/preview/kit/${over}` as never), 600);
    return () => clearTimeout(timer);
  }, [header, page, v, ms, only, ready]);
  return (
    <LargeTitleScreen title="Ajustes">
      <View style={styles.block}>
        <Segmented
          items={[
            { key: "all", label: "Todas", count: 12 },
            { key: "agents", label: "Com agentes", count: 4 },
            { key: "people", label: "Pessoas" },
          ]}
          value={view}
          onChange={setView}
        />
      </View>
      <View style={styles.block}>
        <SearchField value={q} onChangeText={setQ} placeholder="Buscar" />
      </View>
      <SectionHeader title="Conversas" count={3} action={{ label: "Ver todas", onPress: () => {} }} />
      {ROWS.map((row, i) => (
        <ListRow
          key={row.name}
          leading={<View style={[styles.face, { backgroundColor: row.tone }]} />}
          title={row.name}
          sub={row.words}
          time={row.time}
          unread={row.unread}
          divider={i > 0}
          onPress={() => {}}
        />
      ))}
      <SectionHeader title="Preferências" />
      <GroupedList>
        <GroupedRow icon="bell" label="Notificações" value="Todas" chevron onPress={() => {}} />
        <GroupedRow icon="moon" label="Tema escuro" toggle={on} onPress={() => setOn(!on)} />
        <GroupedRow icon="globe" label="Idioma" value="Português" chevron onPress={() => {}} />
        <GroupedRow label="Sair da conta" danger onPress={() => {}} />
      </GroupedList>
      <View style={{ height: 24, backgroundColor: colors.bg }} />
      {ready ? null : <SheetFirst onGone={() => setReady(true)} />}
    </LargeTitleScreen>
  );
}

/** How long the sheet opened first stays up before it closes by itself. */
const SHEET_UP_MS = 2500;

/**
 * A sheet of the app's (`Sheet`), up a moment and closed with nobody at the screen: its list is the sheet's own
 * (TrueSheet's scrollable), as in the app's pickers and menus. Once it is off the screen it is taken out of the tree,
 * so its list goes too, and `onGone` says so.
 */
function SheetFirst({ onGone }: { onGone: () => void }) {
  const [open, setOpen] = useState(true);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOpen(false), SHEET_UP_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);
  if (gone) return null;
  return (
    <Sheet open={open} onClose={() => setOpen(false)} onGone={() => setGone(true)}>
      <GroupedList>
        {["Claro", "Escuro", "Automático"].map((label) => (
          <GroupedRow key={label} label={label} onPress={() => setOpen(false)} />
        ))}
      </GroupedList>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: SCREEN_X, paddingBottom: 12 },
  face: { width: 40, height: 40, borderRadius: 12 },
});
