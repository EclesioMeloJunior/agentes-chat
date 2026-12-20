import { describe, expect, test } from "bun:test";
import { createRequester } from "@agenteschat/client";
import { callsOver } from "../../src/features/calls/routes";

describe("the phone's calls", () => {
  test("Invite asks the server's own routes: an agent, and a person who rings; a voice sample's address", async () => {
    const sent: [string, string, unknown][] = [];
    const base = "https://app.example.com";
    const request = createRequester({
      baseUrl: base,
      fetch: async (url, init = {}) => {
        sent.push([init.method ?? "GET", String(url), init.body ? JSON.parse(String(init.body)) : null]);
        return Response.json({ id: "call-1", participants: [] });
      },
    });
    const calls = callsOver(request, base);
    await calls.addAgent("o1", "call-1", "agent-1");
    await calls.invitePerson("o1", "call-1", "u-ana");
    expect(sent).toEqual([
      ["POST", `${base}/api/app/organizations/o1/calls/call-1/agents`, { agentId: "agent-1" }],
      ["POST", `${base}/api/app/organizations/o1/calls/call-1/people`, { userId: "u-ana" }],
    ]);
    expect(calls.previewUrl("o1", "v1", "en")).toBe(`${base}/api/app/organizations/o1/voices/v1/preview?lang=en`);
  });
});
