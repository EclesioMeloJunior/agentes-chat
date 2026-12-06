import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRIVE_TOP } from "../src/features/drive/logic";

const src = (path: string) => readFileSync(join(import.meta.dir, "..", path), "utf8");

describe("what a launch leaves for after its first screen", () => {
  test("Metro requires a module where it is first used; what must run first is kept in order", () => {
    const metro = src("metro.config.js");
    expect(metro).toContain(
      "transform: { experimentalImportSupport: true, inlineRequires: true, nonInlinedRequires: NOT_INLINED },",
    );
    for (const name of [
      '"react"',
      '"react-native"',
      '"react-native-gesture-handler"',
      '"react-native-reanimated"',
      '"react-native-worklets"',
    ])
      expect(metro.slice(metro.indexOf("const NOT_INLINED"))).toContain(name);
  });

  test("Conversas draws at once; the other tabs once shown or once the app has launched", () => {
    // Each root sits in its section's frame (the iPhone's toolbar where it stands, `SectionRoot`), drawn with it.
    expect(src("app/(app)/(main,sheet)/(tabs)/(chats)/index.tsx")).toContain(
      '<SectionRoot section="chats">\n      <ChatsScreen />',
    );
    for (const [tab, screen] of [
      ["activity", "ActivityScreen"],
      ["agents", "AgentsScreen"],
      ["search", "SearchScreen"],
    ]) {
      const root = src(`app/(app)/(main,sheet)/(tabs)/${tab}/index.tsx`);
      expect(root).toMatch(/const shown = useTabRootShown\((!docked)?\);/);
      expect(root).toContain(`return shown ? (\n    <SectionRoot section="${tab}">\n      <${screen} />`);
    }
    // The Drive's root with the file "View in Drive" came from, outlined.
    expect(src("app/(app)/(main,sheet)/(tabs)/drive/index.tsx")).toContain(
      "<DriveScreen highlightId={isSafeId(artifact) ? artifact : null} />",
    );
    const gate = src("src/features/launch/tab-root.ts");
    expect(gate).toContain("if (focused && !shown) setShown(true);");
    expect(gate).toContain(
      "useEffect(() => (shown || !ahead ? undefined : takeTurn(() => setShown(true))), [shown, ahead]);",
    );
    // One hidden tab per idle moment, the next only after the last one's render.
    expect(gate).toContain("requestAnimationFrame(() => afterLaunch(drawNext));");
  });

  test("on the iPhone's toolbar the sections' hidden roots are never drawn ahead; one in focus still lands on Chats", () => {
    // Drive, Agents and Inbox open in sheets that draw their own screens there, their tabs hidden: their roots wait
    // for a focus instead of a turn after the launch. Elsewhere (the tab bar) they are drawn ahead as before.
    for (const tab of ["drive", "agents", "activity"]) {
      const root = src(`app/(app)/(main,sheet)/(tabs)/${tab}/index.tsx`);
      expect(root).toContain('import { useDocked } from "@/features/dock/here";');
      expect(root).toContain("const docked = useDocked();\n  const shown = useTabRootShown(!docked);");
    }
    // The docked layout is the toolbar's own test: an iPhone with Liquid Glass at compact width.
    expect(src("src/features/dock/here.ts")).toContain("return DOCK_HERE && !wide;");
    // Search opens no sheet (its root is where a link to it goes): drawn ahead everywhere; Chats at once.
    expect(src("app/(app)/(main,sheet)/(tabs)/search/index.tsx")).toContain("const shown = useTabRootShown();");
    expect(src("app/(app)/(main,sheet)/(tabs)/(chats)/index.tsx")).not.toContain("useTabRootShown");
    const gate = src("src/features/launch/tab-root.ts");
    // Drawn ahead unless told not to: no turn taken then...
    expect(gate).toContain("export function useTabRootShown(ahead = true): boolean {");
    expect(gate).toContain("shown || !ahead ? undefined : takeTurn(");
    // ...but a focus (a link that went around the app's router) still draws it at once, and keeps it drawn.
    expect(gate).toContain("const [shown, setShown] = useState(focused);");
    expect(gate).toContain("if (focused && !shown) setShown(true);");
    expect(gate).toContain("return shown || focused;");
    // Drawn, its docked form lands on Chats and opens its sheet over it.
    const bar = src("src/features/dock/SectionBar.tsx");
    expect(bar).toContain("return useDocked() ? <Docked section={section}>{children}</Docked> : children;");
    expect(bar).toContain("useDockedRoot(section, base);");
    const sheet = src("src/features/dock/SectionSheet.tsx");
    expect(sheet).toContain('router.navigate((base || "/(main)") as never);');
    expect(sheet).toContain("openSectionSheet(section, base, query);");
  });

  test("on the iPhone's toolbar the Drive and Inbox sheets' lists are still read after the launch, by the screens' keys", () => {
    const tabs = src("app/(app)/(main,sheet)/(tabs)/_layout.tsx");
    // Only where the toolbar stands (elsewhere the roots drawn ahead read them), once the app is in view.
    expect(tabs).toContain("const docked = DOCK_HERE && !wide;");
    expect(tabs).toMatch(/\{docked \? \(\s*<AfterLaunch>\s*<SectionListsAhead \/>\s*<\/AfterLaunch>\s*\) : null\}/);
    // A leaf that draws nothing, with the screens' own hooks and keys.
    const leaf = tabs.slice(
      tabs.indexOf("const SectionListsAhead = memo(function SectionListsAhead() {"),
      tabs.indexOf("/** Material's navigation bar"),
    );
    expect(leaf).toContain("const orgId = useOrgId();");
    expect(leaf).toContain("useArtifacts(orgId, DRIVE_TOP);");
    expect(leaf).toContain("useDriveFolders(orgId);");
    expect(leaf).toContain('useNotifications(orgId, "all");');
    expect(leaf).toContain("return null;");
    // The Drive as its sheet opens: the top level, nothing searched, every type, by the same filters; its folders.
    expect(DRIVE_TOP).toEqual({ folderId: null });
    const drive = src("src/features/drive/DriveScreen.tsx");
    expect(drive).toContain("function DriveBody({ highlightId = null, folderId = null }");
    expect(drive).toContain('const [q, setQ] = useState("");');
    expect(drive).toContain('const [type, setType] = useState<DriveType>("all");');
    expect(drive).toContain("useMemo(() => driveListFilters(search, type, folderId), [search, type, folderId]);");
    expect(drive).toContain("const list = useArtifacts(orgId, filters);");
    expect(src("app/(app)/(main,sheet)/section/[name].tsx")).toContain(
      'if (name === "drive") return <DriveScreen highlightId={artifact} />;',
    );
    expect(src("src/features/drive/folders.tsx")).toContain("const folders = useDriveFolders(orgId);");
    // The Inbox as its sheet opens from the menu: All (Waiting only from the link that asks for it).
    const inbox = src("src/features/activity/ActivityScreen.tsx");
    expect(inbox).toContain('useState<ActivityFilter>(params.filter === "waiting" ? "waiting" : "all");');
    expect(inbox).toContain('const listFilter = filter === "requests" ? "all" : filter;');
    expect(inbox).toContain("const list = useNotifications(orgId, listFilter);");
  });

  test("the launch never loads the conversation's screen; it is warmed once the app is in view, on a phone too", () => {
    const split = src("src/features/chats/ChatsSplit.tsx");
    expect(split).not.toContain('import { ChatScreen } from "../chat/ChatScreen";');
    expect(split).toContain(
      'const chatScreen = () => require("../chat/ChatScreen") as typeof import("../chat/ChatScreen");',
    );
    expect(split).toContain("useEffect(() => afterLaunch(() => void chatScreen()), []);");
    // A phone (no split): the signed-in app's after-launch work loads it at an idle moment.
    const app = src("app/(app)/_layout.tsx");
    expect(app).toContain('  require("@/features/chat/ChatScreen");\n  require("@/features/chat/screen/ChatList");');
    expect(app.slice(app.indexOf("function AfterLaunchWork()"))).toContain(
      "useEffect(() => afterLaunch(warmChatScreen), []);",
    );
  });

  test("push registration, the Live Activity, the prefetch and the error reports' address wait for the app to be in view; the lightbox doesn't", () => {
    const push = src("src/providers/push.tsx");
    expect(push).toContain("const registering = ready && later;");
    // The notification the app was opened with still opens at once.
    expect(push).toContain("open(Notifications.getLastNotificationResponse());");
    expect(push.slice(push.indexOf("// A tapped notification opens its screen"))).toContain("}, [ready, api, qc]);");
    // Opened before the app's stacks are up (a tap that launches it), the screen still comes with the tabs under it
    // and the system's back: expo-router builds a stack that isn't up yet with only the pushed screen, without its
    // anchor. A tab's root needs none.
    expect(push).toContain("const anchor = landsOnRoot(to) ? undefined : { withAnchor: true };");
    expect(push).toContain("router.push(to, anchor)");
    expect(push).not.toContain('router.push(href ?? "/activity")');
    const work = src("src/features/live-activity/LiveActivityWork.tsx");
    expect(work).toContain("<AfterLaunch>\n      <LiveActivityRegistration />\n    </AfterLaunch>");
    expect(work).not.toContain('from "./useLiveActivity"');
    const app = src("app/(app)/_layout.tsx");
    const later = app.slice(app.indexOf("<AfterLaunch>"), app.indexOf("</AfterLaunch>"));
    expect(later).toContain("<AfterLaunchWork />");
    // The lightbox is mounted with the app (it draws nothing while closed): mounted later, it would register after a
    // sheet's own and open pictures behind that sheet.
    expect(later).not.toContain("<Lightbox />");
    expect(app).toContain("<Lightbox />\n      <AfterLaunch>");
    expect(app.slice(app.indexOf("function AfterLaunchWork()"))).toContain(
      "usePrefetchRecent(orgId, RECENT_PREFETCH, { whole: true });",
    );
    const root = src("app/_layout.tsx");
    expect(root).toContain("<AfterLaunch>\n        <ErrorReports />\n      </AfterLaunch>");
    expect(root.slice(root.indexOf("function Gate()"), root.indexOf("function ErrorReports()"))).not.toContain(
      "useAuthConfig()",
    );
  });

  test("the links opened at launch open our own pages without the AI screens' pieces", () => {
    expect(src("src/features/links/open-web.ts")).toContain('import { openOwnPage } from "./own-page";');
    expect(src("src/features/ai/parts.tsx")).toContain('export { openOwnPage } from "../links/own-page";');
  });
});
