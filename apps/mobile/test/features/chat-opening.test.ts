import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PAGE_AHEAD_SCREENS } from "@agenteschat/client";
import { firstListFrame, initialListFrame, whenIdle } from "../../src/features/chat/screen/reach";
import { chatScreenPiece, chatScreenSource } from "./chat-screen-source";

const chatFile = readFileSync(join(import.meta.dir, "../../src/features/chat/ChatScreen.tsx"), "utf8");

describe("a conversation opening", () => {
  test("it settles when its push ends, at once with no slide (a peek, a conversation swapped in place), 900 ms at most", () => {
    const opening = chatScreenPiece("opening.ts");
    expect(opening).toContain('navigation?.addListener("transitionEnd", end)');
    expect(opening).toContain("const SETTLE_MAX_MS = 900;");
    expect(opening).toContain("useState(() => now || (navigation !== undefined && landed.has(navigation)))");
    // Once settled it stays: a peek that ends keeps what mounted.
    expect(opening).toContain("return settled || now;");
    expect(chatFile).toContain("const settled = useSettled(peeking);");
  });

  test("what its first frame doesn't show waits for it: the read mark, the channel's greeting, the peeking face", () => {
    const chat = chatScreenSource();
    expect(chat).toMatch(/\{settled \? \(\s*<ReadMark/);
    expect(chat).toContain(
      "const greets = channel && !dm && !isThread && member && showList && settled ? channel : null;",
    );
    expect(chat).toContain("{peekAgentId && showList && settled ? <ChatPeek");
    expect(chat).toContain("const pull = usePullPastEnd(listScroll, peekAgentId !== null && settled);");
  });

  test("nothing that sizes the rows, the list, the header or the dock waits for it", () => {
    const chat = chatScreenSource();
    for (const piece of [
      "ConversationList",
      "ChatList",
      "ChatDock",
      "ChatHeader",
      "ChatComposer",
      "Connection",
      "NoAiBanner",
      "UnavailableLines",
      "LineAskBar",
      "WaitingHereBar",
      "AskProbes",
      "PinnedLines",
      "MissionCardView",
    ])
      expect({ piece, held: new RegExp(`settled \\? \\(?\\s*<${piece}\\b`).test(chat) }).toEqual({
        piece,
        held: false,
      });
    // The reveal is as it was: it never waits for the push.
    const place = chatScreenPiece("ChatList.tsx");
    const reveal = place.slice(
      place.indexOf("const revealList = useCallback("),
      place.indexOf("opensAtEnd.current = openFrom"),
    );
    expect(reveal).not.toContain("settled");
  });

  test("iOS reuses the first real screen layout to measure the rows, once", () => {
    const waiting = { listUp: false, size: null };
    const size = { width: 430, height: 932 };
    expect(firstListFrame(waiting, { ...size, width: 0 })).toBe(waiting);
    expect(firstListFrame(waiting, { ...size, height: 0 })).toBe(waiting);
    const open = firstListFrame(waiting, size);
    expect(open).toEqual({ listUp: true, size });
    expect(firstListFrame(open, { width: 932, height: 430 })).toBe(open);
    expect(firstListFrame(open, null)).toBe(open);
  });

  test("a missed layout and a list already mounted on Android keep the list's own measurement", () => {
    const open = firstListFrame({ listUp: false, size: null }, null);
    expect(open).toEqual({ listUp: true, size: null });
    expect(firstListFrame(open, { width: 390, height: 844 })).toBe(open);
  });

  test("a full iPhone push mounts its list with the screen and only trusts a usable window", () => {
    const size = { width: 390, height: 844 };
    expect(initialListFrame(true, true, () => size)).toEqual({ listUp: true, size });
    const rotating = initialListFrame(true, true, () => ({ ...size, height: 0 }));
    expect(rotating).toEqual({ listUp: false, size: null });
    expect(firstListFrame(rotating, size)).toEqual({ listUp: true, size });
  });

  test("a preview, explicit target or pane measures its own room, as does Android", () => {
    const noWindow = (): never => {
      throw new Error("The window isn't the list's viewport");
    };
    expect(initialListFrame(true, false, noWindow)).toEqual({ listUp: false, size: null });
    expect(initialListFrame(false, true, noWindow)).toEqual({ listUp: true, size: null });
    expect(initialListFrame(false, false, noWindow)).toEqual({ listUp: true, size: null });
  });

  test("the push starts on the bar, the composer and the background", () => {
    expect(chatFile).toMatch(/\{listUp \? \(\s*<ChatList\b/);
    // What places the list and listens to it starts with it; a message to go to is scrolled to once it is there.
    expect(chatFile).toContain("const listShows = showList && listUp;");
    expect(chatFile).toContain("showList: listShows,");
    expect(chatScreenPiece("useConversationActions.tsx")).toMatch(/if \(index >= 0\) \{\s*if \(!listUp\) return;/);
    // The requests waiting out of view are read with it (their line shows only once it is placed).
    expect(chatFile).toContain("{listUp ? <AskProbes messages={shownMessages} /> : null}");
    // An empty conversation's greeting, the skeleton and the dock never wait for it.
    expect(chatFile).toContain("{showList ? null : (");
    expect(chatFile).toContain("const skeleton = loading || (showList && !placed && !cachedSlide);");
    expect(chatFile).toContain("{skeleton ? (");
    expect(chatFile).toContain("showList={showList}");
  });

  test("the background is in the first frame of an iPhone's push, from the window it fills", () => {
    expect(chatFile).toContain('walled && Platform.OS === "ios" && !peeking && pane === null ? windowSize() : null');
    expect(chatFile).toContain('const { width, height } = Dimensions.get("window");');
    // The screen's own layout still corrects it, and the same size draws nothing again.
    expect(chatFile).toContain(
      "setWallSize((now) => (now && now.width === width && now.height === height ? now : { width, height }));",
    );
  });

  test("a skeleton that a held conversation never shows starts no pulse", () => {
    const skeleton = readFileSync(join(import.meta.dir, "../../src/features/chat/ChatSkeleton.tsx"), "utf8");
    expect(skeleton).toContain("return late ? <Bones {...props} /> : null;");
    const outer = skeleton.slice(
      skeleton.indexOf("export function ChatSkeleton("),
      skeleton.indexOf("function Bones("),
    );
    expect(outer).not.toContain("usePulse");
    expect(skeleton.slice(skeleton.indexOf("function Bones("))).toContain("const pulse = usePulse();");
  });

  test("measuring builds time each part of the first render and the task that hands it over; others skip the marks", () => {
    const chat = chatScreenSource();
    for (const stage of ["data", "rows", "follow", "send", "actions", "hooks", "header", "dock", "composer", "voice"])
      expect({ stage, marked: chat.includes(`if (PERF_BENCH) markChatOpening("${stage}");`) }).toEqual({
        stage,
        marked: true,
      });
    for (const at of ["wall", "body", "renderEnd"])
      expect(chat).toContain(`{PERF_BENCH ? <OpeningMark at="${at}" /> : null}`);
    expect(chat).toContain('{PERF_BENCH ? <OpeningMark at="commitStart" commit /> : null}');
    expect(chatFile).toContain('markChatOpeningAfter("taskEnd", "frame");');
    expect(chatScreenPiece("ChatList.tsx")).toContain('setTimeout(() => markChatOpening("listTask"), 0);');
    const bench = readFileSync(join(import.meta.dir, "../../src/lib/perf-bench.ts"), "utf8");
    expect(bench).toMatch(
      /export function markChatOpeningAfter\(task: string, frame: string\) \{\s*if \(!PERF_BENCH\) return;/,
    );
  });

  test("an idle step runs once after its gap, and never once cancelled", async () => {
    let runs = 0;
    await new Promise<void>((done) =>
      whenIdle(() => {
        runs++;
        done();
      }),
    );
    expect(runs).toBe(1);
    let late = false;
    const cancel = whenIdle(() => {
      late = true;
    });
    cancel();
    await Bun.sleep(120);
    expect(late).toBe(false);
  });
});

describe("the conversation's pieces", () => {
  test("only the stack route opts into handing off the push before the body", () => {
    expect(chatFile).toMatch(
      /export function ChatScreen\(\{\s*channelId,\s*threadId,\s*handoffId,\s*focusId,\s*openAtEnd = false,\s*pushed = false,\s*\}: \{\s*channelId: string;\s*threadId\?: string \| null;\s*handoffId\?: string \| null;/,
    );
  });

  test("the list's ref, its placement and the place keeping run on the conversation itself, in their order", () => {
    // The list's ref and its inset report, its `onReady`, the sheets' subscription and the focus effect are effects of
    // one component: split apart, their order against each other would change.
    const keep = chatFile.indexOf("useKeepPlace({ sheet, follow })");
    const attach = chatFile.indexOf("const attachList = useCallback(");
    const placement = chatFile.indexOf("useListPlacement({");
    expect(keep).toBeGreaterThan(0);
    expect(attach).toBeGreaterThan(keep);
    expect(placement).toBeGreaterThan(attach);
    expect(chatFile).toContain("list?.reportContentInset({ bottom: listEnd.get() });");
    const keeping = chatScreenPiece("useKeepPlace.ts");
    expect(keeping.indexOf("return sheet.subscribe((open) => {")).toBeLessThan(keeping.indexOf("useFocusEffect("));
    expect(chatScreenPiece("ChatList.tsx")).toContain("const onListReady = useCallback(() => {");
  });

  test("what only the bar shows redraws the bar alone", () => {
    const header = chatScreenPiece("ChatHeader.tsx");
    expect(header).toContain("const [computerWords, setComputerWords] = useState<string | null>(null);");
    expect(header).toContain("const [leadWidth, setLeadWidth] = useState(0);");
    expect(header).toContain("useAgentsQueue(queueAgents)");
    expect(header).toContain("useDmAgentTasks(member && !isThread ? dmAgentId : null)");
    expect(chatFile).not.toContain("setComputerWords");
    expect(chatFile).not.toContain("useAgentsQueue");
  });

  test("older and newer pages load three screens before the list's edge, as on the web, so a quick scroll never waits there", () => {
    const list = chatScreenPiece("ChatList.tsx");
    expect(PAGE_AHEAD_SCREENS).toBe(3);
    expect(list).toContain("onStartReachedThreshold={PAGE_AHEAD_SCREENS}");
    expect(list).toContain("onEndReachedThreshold={PAGE_AHEAD_SCREENS}");
  });

  test("the list's reach, growing, redraws the list alone", () => {
    const list = chatScreenPiece("ChatList.tsx");
    expect(list).toContain("const [reachStep, setReachStep] = useState(0);");
    expect(chatFile).not.toContain("reachStep");
  });
});
