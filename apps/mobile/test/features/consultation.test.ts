import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ConsultPairItem, lineItems } from "@agenteschat/client/lib/consult-group";
import {
  composerRequestFor,
  currentComposerRequest,
  requestComposerText,
  takeComposerRequest,
} from "../../src/features/chat/composer-request";
import { keepLineItems, lineOwnItem } from "../../src/features/chat/logic";
import { consultationHref } from "../../src/features/links/logic";
import { chatScreenSource } from "./chat-screen-source";

test("two agents' conversation opens on its screen, with the conversation that asked", () => {
  expect(consultationHref("q1", "c1")).toBe("/consultation/q1?channel=c1");
  // A row of one opens as it always did; a row of several carries every question, so each agent is reachable.
  expect(consultationHref("q1", "c1", ["q1"])).toBe("/consultation/q1?channel=c1");
  expect(consultationHref("q2", "c1", ["q1", "q2"])).toBe("/consultation/q2?channel=c1&group=q1,q2");
  const route = readFileSync(join(import.meta.dir, "../../app/(app)/consultation/[id].tsx"), "utf8");
  expect(route).toContain('group.split(",").filter(isSafeId)');
});

test("an exchange the line opened is offered as the line had it while the list lacks it", () => {
  const asked = { id: "q-line", answer: "as the line had it" } as ConsultPairItem;
  expect(lineOwnItem("q-line")).toBeUndefined();
  keepLineItems([asked]);
  expect(lineItems(["q-line", "q-gone"], [], lineOwnItem)).toEqual([asked]);
  const listed = { id: "q-line", answer: "as listed" } as ConsultPairItem;
  expect(lineItems(["q-line"], [listed], lineOwnItem)).toEqual([listed]);
});

test("'Falar com o Theo' hands '@theo ' to that conversation's composer, once", () => {
  requestComposerText("c1", "@theo ");
  const asked = currentComposerRequest();
  expect(asked).toMatchObject({ channelId: "c1", text: "@theo " });
  // Only that conversation's screen takes it.
  expect(composerRequestFor(asked, "c1")).toBe(asked);
  expect(composerRequestFor(asked, "c2")).toBeNull();
  // A request that isn't the one waiting leaves it; the one waiting, taken, is gone.
  takeComposerRequest((asked?.at ?? 0) - 1);
  expect(currentComposerRequest()).toBe(asked);
  takeComposerRequest(asked?.at ?? 0);
  expect(currentComposerRequest()).toBeNull();
});

test("two agents' conversation is a sheet over the one that asked, as the web's dialog", () => {
  const layout = readFileSync(join(import.meta.dir, "../../app/(app)/_layout.tsx"), "utf8");
  expect(layout).toContain('<Sheet.Screen name="consultation/[id]" options={full} />');
  const screen = readFileSync(join(import.meta.dir, "../../src/features/chat/ConsultationScreen.tsx"), "utf8");
  expect(screen).toContain("<SheetSurface>");
  expect(screen).not.toContain("PushedHeader");
  // A row of several: the sheet is named as the row is and offers each asked agent, saying where it stands.
  expect(screen).toContain("consultChoices(items");
  expect(screen).toContain("t(consultChoiceKey(ch.state, ch.item))");
  expect(screen).toContain("<Segmented");
  // In the look of a conversation of two (the direct conversations', bubbles by default), as the chat it opened from,
  // with each agent's name and face over its words (a channel's look was lines).
  expect(screen).toContain("const twoLook = useConversationLook(true);");
  expect(screen).toContain("const look = useMemo(() => ({ ...twoLook, names: true, faces: true }), [twoLook]);");
  expect(screen).not.toContain("useConversationLook(false)");
});

test("the composer names whom it writes to in its placeholder only: no face in an agent's field", () => {
  const composer = readFileSync(join(import.meta.dir, "../../src/ui/Composer.tsx"), "utf8");
  expect(composer).not.toMatch(/\bface\?:/);
  const agentScreen = readFileSync(join(import.meta.dir, "../../src/features/computer/AgentScreen.tsx"), "utf8");
  for (const screen of [chatScreenSource(), agentScreen]) expect(screen).not.toMatch(/\bface[=:]\s*[{<]<?AgentFace/);
});

test("an agent's reply that passes on another agent's words quotes nothing: their bubble folds away", () => {
  const rows = readFileSync(join(import.meta.dir, "../../src/features/chat/screen/useChatRows.ts"), "utf8");
  expect(rows).toContain("placeConsults(");
  expect(rows).toContain("relays.relayed.has(m.id)");
  // Words no message of the asker passes on: the question's talk line in their place, never a message row.
  expect(rows).toContain("if (standIn) return { ...row, standIn, grouped: false };");
  expect(rows).toContain("relays.standIns.has(prev.message.id)");
  const list = readFileSync(join(import.meta.dir, "../../src/features/chat/screen/ChatList.tsx"), "utf8");
  expect(list).toContain("askerId={item.standIn.agentId}");
  const row = readFileSync(join(import.meta.dir, "../../src/features/chat/MessageRow.tsx"), "utf8");
  expect(row).not.toContain("RelayQuote");
  expect(row).not.toContain("relay?.consultation");
});

test("the team's right hand asked: one quiet line says whom it worked for and whose AI it took", () => {
  const screen = readFileSync(join(import.meta.dir, "../../src/features/chat/ConsultationScreen.tsx"), "utf8");
  expect(screen).toContain("thoughtWithLine(t, q.thoughtWith, memberName)");
  // First names from the viewer's directory; one it lacks is left out.
  expect(screen).toContain("return name ? firstName(name) : undefined;");
  expect(screen).toMatch(/\{thought \? \(\s*<Text variant="caption" tone="faint"/);
});
