import assert from "node:assert/strict";
import { resolve } from "node:path";
import { BROWSER_DEVICE_PATH, type BrowserCommand, type BrowserRisk } from "@agenteschat/adapters/browser-device";
import type { ModelRequest } from "../../../packages/providers/src";
import type { FakeReply } from "../../../packages/providers/src/fake";
import type { SocketData } from "../../server/src/realtime/ws";
import { browser, createTestServer, seedOrg, signUp } from "../../server/test/harness";

type Step = {
  action: "devices" | BrowserCommand["action"];
  label?: string;
  text?: string;
  url?: string;
  key?: string;
  pixels?: number;
  risk?: BrowserRisk;
  /** Time spent deciding on the next step, to make a live gesture observable in a recording. */
  thinkMs?: number;
};
type Result = { content: string; isError?: boolean; images?: unknown[] };

/** The only stand-in in the agent loop is the model. It must use the tab and ref returned by the last real tool call. */
export class TestModel {
  steps: Step[] = [];
  results: Result[] = [];
  private final = "";
  private tab = "";
  private controls: { ref: string; label: string }[] = [];
  private previous?: Step;
  error?: Error;

  plan(steps: Step[], final: string) {
    this.steps = [...steps];
    this.results = [];
    this.final = final;
    this.tab = "";
    this.controls = [];
    this.previous = undefined;
  }
  reply = (req: ModelRequest): FakeReply => {
    if (!this.final) return { chunks: ["OK"] };
    // Revoking the grant removes the tool from the next turn. That turn still carries the canceled call's result.
    const previous = req.messages.at(-1)?.content;
    const result = Array.isArray(previous) ? previous.find((b) => b.type === "tool_result") : undefined;
    if (!req.tools?.some((tool) => tool.name === "personal_browser") && !(this.previous && result))
      return { chunks: ["OK"] };
    try {
      if (this.previous) {
        assert(result?.type === "tool_result", "Expected the tool result");
        this.results.push(result);
        console.log(this.previous.action, result.isError ? "refused" : "ok", result.content.slice(0, 145));
        if (result.isError) this.steps = [];
        else if (["tabs", "open", "navigate", "read"].includes(this.previous.action)) {
          const data = JSON.parse(
            result.content.slice(result.content.indexOf("\n") + 1, result.content.lastIndexOf("\n")),
          );
          if (this.previous.action === "tabs") {
            assert.equal(data.length, 1, "Only the test site was shared");
            this.tab = data[0].tab;
          } else if (this.previous.action === "read") this.controls = data.controls;
          else this.tab = data.tab;
        }
      }
      this.previous = this.steps.shift();
      if (this.previous) {
        const { label, thinkMs, ...args } = this.previous;
        const control = label ? this.controls.find((c) => c.label === label) : undefined;
        if (label) assert(control, `Missing control ${label}`);
        const input = {
          ...args,
          ...(this.tab && args.action !== "open" ? { tab: this.tab } : {}),
          ...(control ? { ref: control.ref } : {}),
        };
        return {
          chunks: thinkMs ? [""] : [],
          hold: thinkMs ? Bun.sleep(thinkMs) : undefined,
          toolUses: [{ name: "personal_browser", input }],
        };
      }
    } catch (err) {
      this.error = err instanceof Error ? err : new Error(String(err));
    }
    const message = this.final;
    this.final = "";
    return { chunks: [message] };
  };
}

export async function fixture() {
  const model = new TestModel();
  const port = Number(process.env.EXTENSION_TEST_PORT ?? 49783);
  const origin = `http://127.0.0.1:${port}`;
  const t = await createTestServer({
    env: { ALLOW_SIGNUP: "true", PUBLIC_URL: origin },
    webDir: resolve(import.meta.dir, "../../web/dist"),
    reply: model.reply,
  });
  const owner = browser(t, origin);
  await signUp(owner, "ada@example.com");
  const { orgId, agentId } = await seedOrg(owner);
  const path = `/api/app/organizations/${orgId}`;
  assert.equal((await owner(`${path}/onboarding`, { method: "PATCH", json: { finished: true } })).status, 200);

  const site = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(Bun.file(resolve(import.meta.dir, "site.html"))),
  });
  const traffic = { poll: 0, status: 0, begin: 0, answer: 0, limited: 0 };
  const server = Bun.serve<SocketData>({
    port,
    hostname: "127.0.0.1",
    idleTimeout: 120,
    fetch: (req, srv) =>
      t.realtime.fetch(req, srv, async (r) => {
        const response = await t.app.fetch(r);
        const action = new URL(r.url).pathname.split(`${BROWSER_DEVICE_PATH}/`)[1];
        if (action === "poll" || action === "status" || action === "begin" || action === "answer") traffic[action]++;
        if (action && response.status === 429) traffic.limited++;
        // The server has delivered the result to the agent. Its acknowledgement can reach the worker later.
        if (action === "answer" && traffic.answer === 1) await Bun.sleep(1200);
        return response;
      }),
    websocket: t.realtime.websocket,
  });
  let draining: Promise<unknown> | undefined;
  const timer = setInterval(() => {
    if (!draining)
      draining = t
        .drain()
        .catch((err) => {
          model.error = err;
        })
        .finally(() => {
          draining = undefined;
        });
  }, 120);
  return {
    owner,
    orgId,
    agentId,
    origin,
    path,
    model,
    traffic,
    site: `http://localhost:${site.port}`,
    /** The same pages on another origin, for a link that leaves the site. */
    other: `http://127.0.0.1:${site.port}`,
    async close() {
      clearInterval(timer);
      await Promise.all([server.stop(true), site.stop(true)]);
      await draining;
      await t.close();
    },
  };
}
