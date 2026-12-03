import { afterEach, describe, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { createProductHelpToolSource, insertMessage, productHelp, productHelpGuidance, type ToolContext } from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

const links = (answer: string) => [...answer.matchAll(/^Link: (\S+)$/gm)].map((m) => m[1]);

describe("product_help: the help pages for agents", () => {
  test("finds the sections a question is about, with their public links, at most three", () => {
    const vps = productHelp("connect a VPS server", "en", "cloud");
    expect(links(vps)[0]).toBe("https://agentes.chat/docs/computers#web");
    expect(vps).toContain("**A server or VPS**");
    expect(links(vps).length).toBeLessThanOrEqual(3);
    // The person's language first, English beside it for a query in English.
    expect(links(productHelp("como trocar a conta de IA de um agente", "pt-BR", "cloud"))[0]).toBe(
      "https://agentes.chat/pt/docs/ai-plans#switch",
    );
    expect(links(productHelp("Devin one sign-in per agent", "pt-BR", "cloud"))).toContain(
      "https://agentes.chat/docs/ai-plans#per-agent",
    );
  });

  test("a page keeps the search to it, and links between pages become public addresses", () => {
    const answer = productHelp("Devin sign-in per agent", "en", "cloud", "ai-plans");
    expect(links(answer).every((l) => l?.startsWith("https://agentes.chat/docs/ai-plans#"))).toBe(true);
    expect(answer).toContain("(https://agentes.chat/docs/workspace-computer)");
    expect(answer).not.toContain("](/help/");
  });

  test("only the pages of the server's edition", () => {
    const cloud = links(productHelp("install the server with Docker", "en", "cloud"));
    expect(cloud.some((l) => l?.includes("/install-on-a-server"))).toBe(false);
    expect(links(productHelp("install the server with Docker", "en", "selfhost"))[0]).toContain("/install-on-a-server");
    expect(links(productHelp("workspace computer", "en", "selfhost", "workspace-computer"))).not.toContain(
      "https://agentes.chat/docs/workspace-computer",
    );
  });

  test("nothing found: it lists the pages and says not to guess", () => {
    const answer = productHelp("zzzz qqqq", "en", "cloud");
    expect(links(answer)).toEqual([]);
    expect(answer).toContain("ai-plans (AI plans and accounts)");
    expect(answer).not.toContain("install-on-a-server");
    expect(answer).toContain("say you're not sure rather than guess");
  });

  test("the tool answers in the language of the person behind the run", async () => {
    const fx = await setup({ toolSources: [createProductHelpToolSource("selfhost")] });
    f = fx;
    await fx.db.update(schema.users).set({ locale: "pt-BR" }).where(eq(schema.users.id, fx.owner.id));
    const msg = await insertMessage(fx.db, {
      orgId: fx.org.id,
      channelId: fx.general.id,
      author: { type: "person", userId: fx.owner.id },
      body: "@dev onde conecto um servidor?",
    });
    const [run] = await fx.db
      .insert(schema.agentRuns)
      .values({
        orgId: fx.org.id,
        agentId: fx.agent.id,
        channelId: fx.general.id,
        threadRootId: msg.id,
        triggerMessageId: msg.id,
        trigger: "mention",
        hop: 1,
        status: "running",
      })
      .returning();
    if (!run) throw new Error("no run");
    const ctx: ToolContext = {
      db: fx.db,
      orgId: fx.org.id,
      agentId: fx.agent.id,
      runId: run.id,
      channelId: fx.general.id,
      threadRootId: msg.id,
      triggerMessageId: msg.id,
    };
    const r = await fx.tools?.invoke(ctx, {
      toolUseId: "tu_help",
      name: "product_help",
      input: { query: "conectar servidor VPS" },
    });
    if (r?.type !== "result") throw new Error(`expected a result, got ${r?.type}`);
    expect(links(r.output.content)[0]).toBe("https://agentes.chat/pt/docs/computers#web");
  });

  test("the prompt's line points at the tool, offers the screen only with its tool, and names where a VPS goes", () => {
    expect(productHelpGuidance(true)).toContain("`offer_open_page`");
    expect(productHelpGuidance(false)).not.toContain("offer_open_page");
    expect(productHelpGuidance(false)).toContain("a server or a VPS is connected under Settings › Devices");
  });
});
