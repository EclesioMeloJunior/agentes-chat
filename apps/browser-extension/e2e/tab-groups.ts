import assert from "node:assert/strict";
import type { BrowserContext, Worker } from "playwright-core";
import type { fixture } from "./fixture";
import { picture, type sidePanel, toolbar, until } from "./panel";

type Panel = Awaited<ReturnType<typeof sidePanel>>;
type Group = { id: number; title: string; color: string; tabs: number[] };

// Only the test driver can inspect Chromium's tab strip. No group identifiers go to the server.
export const groups = (sw: Worker) =>
  sw.evaluate<Group[]>(`chrome.tabGroups.query({}).then(async groups => {
    const tabs = await chrome.tabs.query({});
    return groups.map(({id,title,color}) => ({id,title,color,tabs:tabs.filter(t=>t.groupId===id).map(t=>t.id)}));
  })`);

export async function agentGroup(sw: Worker, count: number) {
  const group = await until(async () => {
    const all = await groups(sw);
    const group = all[0];
    return all.length === 1 && group?.tabs.length === count && group.title ? group : undefined;
  }, `one group with ${count} agent tabs`);
  assert.equal(group.title, "Dev - agentes.chat");
  assert.equal(group.color, "blue");
  return group;
}

/**
 * Start in the DM with no shared tab. The agent opens two real pages on its own, with no site question, then uses the
 * second one's live controls (ADR 0304, addendum of 2026-12-14).
 */
export async function openFromChat(ctx: BrowserContext, panel: Panel, t: Awaited<ReturnType<typeof fixture>>) {
  const { site, agentId, orgId, origin, model } = t;
  const { sw, click, has, evaluate } = panel;
  assert.deepEqual(await groups(sw), []);
  const opening = ctx.waitForEvent("page");
  await click("Conversar no app");
  const dm = await opening;
  await dm.waitForURL(`${origin}/org/${orgId}/dm/agent/${agentId}`);
  const composer = dm.locator(".ac-composer textarea:visible").first();
  const task = "Revisar o roteiro";
  const done = "Abri Hoje e Amanhã no seu navegador. Adicionei “Revisar o roteiro” à lista de amanhã.";
  const recording = !!process.env.EXTENSION_SHOTS;
  model.plan(
    [
      { action: "devices" },
      { action: "open", url: `${site}/hoje` },
      { action: "read" },
      { action: "open", url: `${site}/amanha`, thinkMs: recording ? 2200 : 400 },
      { action: "read", thinkMs: recording ? 1300 : 100 },
      { action: "fill", label: "Nova tarefa", text: task },
      { action: "read", thinkMs: recording ? 900 : 100 },
      { action: "click", label: "Adicionar" },
      { action: "read", thinkMs: 400 },
    ],
    done,
  );
  const request =
    "No meu navegador, abra Hoje e Amanhã do Estúdio Aurora em duas abas. Adicione “Revisar o roteiro” para amanhã.";
  await composer.fill(request);
  await picture("10-pedido");
  const first = ctx.waitForEvent("page", { timeout: 10000 });
  await composer.press("Enter");
  const today = await first;
  await today.waitForURL(`${site}/hoje`);
  const one = await agentGroup(sw, 1);
  await picture("12-hoje");
  const tomorrow = await until(
    async () => ctx.pages().find((p) => p.url() === `${site}/amanha`),
    "the second page opened by the agent",
  );
  const both = await agentGroup(sw, 2);
  assert.equal(one.id, both.id);
  assert(one.tabs.every((id) => both.tabs.includes(id)));
  await picture("13-amanha");
  await tomorrow.getByRole("listitem").filter({ hasText: task }).waitFor();
  await picture("14-agendado");
  assert.equal(await today.getByText(task).count(), 0);
  await dm.bringToFront();
  await dm.locator(".channel__messages .ac-msg").filter({ hasText: done }).last().waitFor();
  if (model.error) throw model.error;
  assert.equal(model.results.length, 9);
  assert(model.results.at(-1)?.content.includes(task));
  assert.equal(await evaluate<number>("window.reviews.size"), 0);
  await has("2 abas compartilhadas");
  await picture("15-resposta");

  await tomorrow.bringToFront();
  await click("Parar de compartilhar");
  assert.deepEqual(await agentGroup(sw, 1), one);
  await today.bringToFront();
  await click("Parar de compartilhar");
  await until(async () => (await groups(sw)).length === 0, "remove the final group without closing its tabs");
  assert(!today.isClosed() && !tomorrow.isClosed());
  // Every site stays the installation's own grant: the extension keeps it after the last tab.
  assert(await sw.evaluate<boolean>("chrome.permissions.contains({origins:['<all_urls>']})"));
  await tomorrow.close();
  await today.close();
  await dm.close();
  await evaluate("window.reviews.clear()");
  console.log("Opened both tabs from the DM with no site question, grouped them and changed only tomorrow");
}

const activeId = (sw: Worker) =>
  sw.evaluate<number>("chrome.tabs.query({active:true,lastFocusedWindow:true}).then(([t])=>t.id)");

/** Keep the tab in the group through the next real tabs call. TestModel checks that only the shared tab is listed. */
export async function addPersonalTab(ctx: BrowserContext, sw: Worker, site: string, groupId: number) {
  const page = await ctx.newPage();
  await page.goto(`${site}/pessoal`);
  await page.bringToFront();
  const id = await activeId(sw);
  await sw.evaluate(`chrome.tabs.group({tabIds:${id},groupId:${groupId}})`);
  const group = await agentGroup(sw, 2);
  assert(group.tabs.includes(id));
  assert.equal(await page.locator("html > div").count(), 0);
  return page;
}

export async function personalLayout(ctx: BrowserContext, panel: Panel, site: string) {
  const { sw, has, click } = panel;
  const page = await ctx.newPage();
  await page.goto(`${site}/pesquisa`);
  await page.bringToFront();
  const tabId = await activeId(sw);
  const title = () => sw.evaluate<string>(`chrome.action.getTitle({tabId:${tabId}})`);
  const original = await title();
  const share = async () => {
    toolbar();
    await click("Compartilhar esta aba");
    await has("Parar de compartilhar");
    assert.equal(await title(), "Dev - agentes.chat");
  };
  const stop = async () => {
    await click("Parar de compartilhar");
    await until(async () => (await title()) === original, "restore the original toolbar title");
  };
  const id = await sw.evaluate<number>(`chrome.tabs.group({tabIds:${tabId}})`);
  await sw.evaluate(`chrome.tabGroups.update(${id},{title:'Pesquisa',color:'green'})`);
  const personal = [{ id, title: "Pesquisa", color: "green", tabs: [tabId] }];
  await share();
  assert.deepEqual(await groups(sw), personal);
  await stop();
  assert.deepEqual(await groups(sw), personal);
  await sw.evaluate(`chrome.tabs.ungroup(${tabId})`);
  await sw.evaluate(`chrome.tabs.update(${tabId},{pinned:true})`);
  await share();
  assert.deepEqual(await groups(sw), []);
  await stop();
  assert(await sw.evaluate<boolean>(`chrome.tabs.get(${tabId}).then(t=>t.pinned)`));
  await page.close();
  console.log("Preserved a personal group and a pinned tab while identifying the agent in the toolbar");
}
