import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chatScreenPiece } from "./chat-screen-source";

const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8").replace(/\s+/g, " ");

test("an agent whose plan answers only its owner: the phone says it before sending, as the web, with the way out", () => {
  const dock = chatScreenPiece("ChatDock.tsx").replace(/\s+/g, " ");
  // Its DM: the note in place of the composer, and no field.
  expect(dock).toContain("dmAgent && planKeepsOut(dmAgent) ? (");
  expect(dock).toContain("<AgentPlanOwnerOnly agent={dmAgent} />");
  expect(dock).toContain("!(dmAgent && (!canTalk(dmAgent) || planKeepsOut(dmAgent)))");
  // Its page: the same note instead of the message field.
  const profile = src("features/agents/AgentProfileScreen.tsx");
  expect(profile).toContain("const docked = talksHere && talkable && !noDm && !planOnly;");
  expect(profile).toContain("<AgentPlanOwnerOnly agent={agent} />");
  // The composer's line and the line under my message share the web's words and actions.
  const asks = src("features/chat/TalkAsks.tsx");
  expect(asks).toContain('usePlanShare(line.kind === "plan" ? agent : undefined, { resend: true })');
  expect(asks).toContain("const share = usePlanShare(agent);");
  // The server's live notice for its plan gives way to that line.
  expect(src("features/chat/ReachLines.tsx")).toContain(
    'n.code !== "audience.plan_owner_only" || !planKeepsOut(dir.agentById.get(n.agentId))',
  );
});

test("the way out: the plan's owner or an admin opens it to everyone after a confirm in place, anyone else asks", () => {
  const share = src("features/chat/PlanOwnerOnly.tsx");
  expect(share).toContain("planKeepsOut(agent)");
  expect(share).toContain('{ accountId, permissions: { reply: { mode: "everyone", userIds: [], roleIds: [] } } }');
  expect(share).toContain("if (!confirming) return { text, actions: [ask], busy };");
  expect(share).toContain("openDm({ userId: ownerUserId }, { push: true })");
  expect(share).not.toContain("Alert.");
});
