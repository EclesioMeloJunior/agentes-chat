import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
    expect(src("app/(app)/(main)/(tabs)/(chats)/index.tsx")).toContain("return <ChatsScreen />;");
    for (const [tab, screen] of [
      ["activity", "ActivityScreen"],
      ["agents", "AgentsScreen"],
      ["search", "SearchScreen"],
    ])
      expect(src(`app/(app)/(main)/(tabs)/${tab}/index.tsx`)).toContain(
        `return useTabRootShown() ? <${screen} /> : null;`,
      );
    // The Drive's root with the file "Ver no Drive" came from, outlined.
    expect(src("app/(app)/(main)/(tabs)/drive/index.tsx")).toContain(
      "return useTabRootShown() ? <DriveScreen highlightId={isSafeId(artifact) ? artifact : null} /> : null;",
    );
    const gate = src("src/features/launch/tab-root.ts");
    expect(gate).toContain("if (focused && !shown) setShown(true);");
    expect(gate).toContain("useEffect(() => (shown ? undefined : takeTurn(() => setShown(true))), [shown]);");
    // One hidden tab per idle moment, the next only after the last one's render.
    expect(gate).toContain("requestAnimationFrame(() => afterLaunch(drawNext));");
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
