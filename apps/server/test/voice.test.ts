import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { setBillingHold, VOICE_MAX_BYTES } from "@agenteschat/engine";
import { type Browser, browser, createTestServer, signUp, type TestServer } from "./harness";

/** Voice messages over HTTP (ADR 0100): sending, playing, expiry, the switch and the owner's provider. */

let t: TestServer | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

/** A fake Groq: the words of any recording. */
const groq = (async () => Response.json({ text: "Ada, oi" })) as unknown as typeof fetch;

async function start(env: Record<string, string> = { GROQ_API_KEY: "groq-key-1234" }, speechFetch = groq) {
  const server = await createTestServer({
    env: { ALLOW_SIGNUP: "true", ...env },
    speechFetch,
    signedBlobs: false,
  });
  t = server;
  const owner = browser(server);
  await signUp(owner, "owner@example.com");
  const other = browser(server);
  await signUp(other, "other@example.com");
  const created = (await (await owner("/api/app/organizations", { json: { name: "Acme" } })).json()) as {
    organization: { id: string };
    generalChannelId: string;
  };
  return { server, owner, other, orgId: created.organization.id, channelId: created.generalChannelId };
}

function send(b: Browser, orgId: string, channelId: string, over: Record<string, string> = {}, name = "voice.m4a") {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(32)], name));
  form.set("durationMs", "2000");
  form.set("peaks", "[0.2,0.4]");
  form.set("clientId", crypto.randomUUID());
  for (const [key, value] of Object.entries(over)) form.set(key, value);
  return b(`/api/app/organizations/${orgId}/channels/${channelId}/voice`, { method: "POST", body: form });
}

const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

test("a recording is stored and played back, with ranges", async () => {
  const { owner, orgId, channelId } = await start();
  const res = await send(owner, orgId, channelId);
  expect(res.status).toBe(202);
  const { clipId } = (await res.json()) as { clipId: string };
  const audio = await owner(`/api/app/organizations/${orgId}/voice/${clipId}/audio`);
  expect(audio.status).toBe(200);
  expect(audio.headers.get("content-type")).toBe("audio/x-m4a");
  expect(audio.headers.get("x-content-type-options")).toBe("nosniff");
  const part = await owner(`/api/app/organizations/${orgId}/voice/${clipId}/audio`, {
    headers: { range: "bytes=0-9" },
  });
  expect(part.status).toBe(206);
  expect(part.headers.get("content-range")).toBe("bytes 0-9/32");
});

test("a browser's .webm recording arrives as video and is kept as audio", async () => {
  const { owner, orgId, channelId } = await start();
  const res = await send(owner, orgId, channelId, {}, "voice.webm");
  expect(res.status).toBe(202);
  const { clipId } = (await res.json()) as { clipId: string };
  const audio = await owner(`/api/app/organizations/${orgId}/voice/${clipId}/audio`);
  expect(audio.headers.get("content-type")).toBe("audio/webm");
});

test("what isn't audio is refused, and an outsider can't play one", async () => {
  const { owner, other, orgId, channelId } = await start();
  const refused = await send(owner, orgId, channelId, {}, "page.html");
  expect(refused.status).toBe(400);
  expect(await errorCode(refused)).toBe("voice.bad_type");
  const { clipId } = (await (await send(owner, orgId, channelId)).json()) as { clipId: string };
  const res = await other(`/api/app/organizations/${orgId}/voice/${clipId}/audio`);
  expect([403, 404]).toContain(res.status);
});

test("a swept recording answers 410", async () => {
  const { server, owner, orgId, channelId } = await start();
  const { clipId } = (await (await send(owner, orgId, channelId)).json()) as { clipId: string };
  await server.db
    .update(schema.voiceClips)
    .set({ audioDeletedAt: new Date(), status: "sent" })
    .where(eq(schema.voiceClips.id, clipId));
  const res = await owner(`/api/app/organizations/${orgId}/voice/${clipId}/audio`);
  expect(res.status).toBe(410);
  expect(await errorCode(res)).toBe("voice.expired");
});

test("the workspace's switch and the server's engine decide the microphone", async () => {
  const { owner, orgId, channelId } = await start();
  const settings = async () =>
    (await (await owner(`/api/app/organizations/${orgId}/settings`)).json()) as {
      voiceMessages: boolean;
      voiceAvailable: boolean;
    };
  expect(await settings()).toMatchObject({ voiceMessages: true, voiceAvailable: true });
  await owner(`/api/app/organizations/${orgId}/settings`, { method: "PATCH", json: { voiceMessages: false } });
  expect((await settings()).voiceMessages).toBe(false);
  const refused = await send(owner, orgId, channelId);
  expect(refused.status).toBe(409);
  expect(await errorCode(refused)).toBe("voice.unavailable");
  const allowed = await owner(`/api/app/organizations/${orgId}/voice/allowed`);
  expect(await allowed.json()).toEqual({ allowed: false });
});

test("a workspace with no plan in force gets no words: voice comes with a plan, and nothing is stored", async () => {
  const heard: string[] = [];
  const counting = (async (url: string | URL | Request) => {
    heard.push(String(url));
    return Response.json({ text: "Ada, oi" });
  }) as unknown as typeof fetch;
  const { server, owner, orgId, channelId } = await start(undefined, counting);
  for (const hold of ["payment", "unpaid", "ended"] as const) {
    await setBillingHold({ db: server.db }, orgId, hold);
    const refused = await send(owner, orgId, channelId);
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("voice.plan");
    const allowed = await owner(`/api/app/organizations/${orgId}/voice/allowed`);
    expect(await allowed.json()).toEqual({ allowed: false, reason: "plan" });
  }
  expect(await server.db.select().from(schema.voiceClips).where(eq(schema.voiceClips.orgId, orgId))).toEqual([]);
  expect(heard).toEqual([]);
  await setBillingHold({ db: server.db }, orgId, null);
  expect((await send(owner, orgId, channelId)).status).toBe(202);
  expect(await (await owner(`/api/app/organizations/${orgId}/voice/allowed`)).json()).toEqual({ allowed: true });
});

test("with no engine the microphone stays: notes go as audio, and the settings say so and name the owner", async () => {
  const { owner, orgId, channelId } = await start({ SPEECH_ENGINES: "" });
  const settings = (await (await owner(`/api/app/organizations/${orgId}/settings`)).json()) as Record<string, unknown>;
  expect(settings).toMatchObject({ voiceMessages: true, voiceAvailable: false, speechState: "none" });
  expect(settings.speechOwner).toMatchObject({ name: expect.any(String) });
  expect((await send(owner, orgId, channelId)).status).toBe(202);
  expect(await (await owner(`/api/app/organizations/${orgId}/voice/allowed`)).json()).toEqual({ allowed: true });
});

test("a server of one's own that asked for it hears when someone is about to record, with the workspace", async () => {
  const calls: { url: string; method?: string; headers?: RequestInit["headers"] }[] = [];
  const own = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method, headers: init?.headers });
    return new Response(null, { status: 202 });
  }) as unknown as typeof fetch;
  const { owner, orgId } = await start(
    {
      SPEECH_ENGINES: "local",
      LOCAL_SPEECH_URL: "http://speech.test/v1",
      LOCAL_SPEECH_API_KEY: "own-server-key",
      LOCAL_SPEECH_WARM: "on",
    },
    own,
  );
  const allowed = await owner(`/api/app/organizations/${orgId}/voice/allowed`);
  expect(await allowed.json()).toEqual({ allowed: true });
  await Bun.sleep(5);
  expect(calls.filter((call) => call.url.endsWith("/warm"))).toEqual([
    {
      url: "http://speech.test/v1/warm",
      method: "POST",
      headers: { authorization: "Bearer own-server-key", "x-agentes-org": orgId },
    },
  ]);
});

test("with no engine there is no voice", async () => {
  const { owner, orgId } = await start({});
  const settings = await (await owner(`/api/app/organizations/${orgId}/settings`)).json();
  expect(settings).toMatchObject({ voiceAvailable: false });
});

test("the provider is only for the installation's owner", async () => {
  const { owner, other } = await start();
  expect((await owner("/api/app/speech-key")).status).toBe(200);
  expect((await other("/api/app/speech-key")).status).toBe(404);
  const saved = await owner("/api/app/speech-key", {
    method: "PUT",
    json: { provider: "groq", apiKey: "good-key-5678" },
  });
  expect(saved.status).toBe(200);
  const view = await saved.json();
  expect(view).toMatchObject({ provider: "groq", hint: "5678", state: "ok" });
  expect(JSON.stringify(view)).not.toContain("good-key");
});

test("the speech model on this computer is only for the installation's owner, and says where it can't go", async () => {
  const { owner, other } = await start({});
  expect((await other("/api/app/speech-local")).status).toBe(404);
  const view = (await (await owner("/api/app/speech-local")).json()) as Record<string, unknown>;
  // No files folder in this test server: nowhere to keep it.
  expect(view).toMatchObject({ fit: "platform", status: { state: "off" }, needDiskBytes: 2 * 2 ** 30 });
  expect(view.sizeBytes).toBe(773369957);
  const put = await owner("/api/app/speech-local", { method: "PUT", json: {} });
  expect(put.status).toBe(200);
  expect(((await put.json()) as { status: unknown }).status).toEqual({ state: "off" });
});

test("on agentes.chat the provider can't be chosen", async () => {
  const origin = "https://app.agentes.chat";
  const server = await createTestServer({ env: { ALLOW_SIGNUP: "true", PUBLIC_URL: origin }, speechFetch: groq });
  t = server;
  const owner = browser(server);
  await owner("/api/auth/sign-up/email", {
    json: { email: "owner@example.com", password: "correct horse battery", name: "Owner" },
    origin,
  });
  expect((await owner("/api/app/speech-key", { origin })).status).toBe(404);
  expect((await owner("/api/app/speech-local", { origin })).status).toBe(404);
});

test("a recording past the size is refused even when the request states no length", async () => {
  const { owner, orgId, channelId } = await start();
  const chunk = new Uint8Array(1024 * 1024);
  let left = VOICE_MAX_BYTES / chunk.length + 2;
  const res = await owner(`/api/app/organizations/${orgId}/channels/${channelId}/voice`, {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=x" },
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left-- > 0) controller.enqueue(chunk);
        else controller.close();
      },
    }),
  });
  expect(res.status).toBe(413);
  expect(await errorCode(res)).toBe("voice.too_large");
});

/** A file uploaded to a workspace's Drive, as the composer uploads one before sending. */
async function uploadFile(b: Browser, orgId: string, name: string) {
  const form = new FormData();
  form.set("file", new File([new TextEncoder().encode("x")], name, { type: "text/plain" }));
  form.set("title", name);
  const res = await b(`/api/app/organizations/${orgId}/artifacts/files`, { method: "POST", body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

test("typed text and files go with the take, in one message", async () => {
  const { server, owner, orgId, channelId } = await start();
  const fileId = await uploadFile(owner, orgId, "notas.txt");
  const res = await send(owner, orgId, channelId, { text: "Olha o arquivo", attachments: JSON.stringify([fileId]) });
  expect(res.status).toBe(202);
  await server.drain();
  const posted = await server.db.select().from(schema.messages).where(eq(schema.messages.channelId, channelId));
  const voice = posted.filter((m) => m.meta.voice);
  expect(voice).toHaveLength(1);
  expect(voice[0]?.body).toBe("Olha o arquivo\n\nAda, oi");
  expect(voice[0]?.meta.artifacts).toMatchObject([{ id: fileId, title: "notas.txt" }]);
});

test("the typed text and the files are refused as a typed message's would be, and nothing is stored", async () => {
  const { server, owner, other, orgId, channelId } = await start();
  const tooLong = await send(owner, orgId, channelId, { text: "x".repeat(100_001) });
  expect(tooLong.status).toBe(400);
  expect(await errorCode(tooLong)).toBe("message.too_long");
  const elsewhere = (await (await other("/api/app/organizations", { json: { name: "Atlas" } })).json()) as {
    organization: { id: string };
  };
  const theirs = await uploadFile(other, elsewhere.organization.id, "deles.txt");
  const foreign = await send(owner, orgId, channelId, { attachments: JSON.stringify([theirs]) });
  expect(foreign.status).toBe(400);
  expect(await errorCode(foreign)).toBe("message.attachment_not_found");
  const garbled = await send(owner, orgId, channelId, { attachments: "not json" });
  expect(garbled.status).toBe(400);
  const notIds = await send(owner, orgId, channelId, { attachments: JSON.stringify(["../x"]) });
  expect(notIds.status).toBe(400);
  const eleven = await Promise.all(Array.from({ length: 11 }, (_, i) => uploadFile(owner, orgId, `f${i}.txt`)));
  const tooMany = await send(owner, orgId, channelId, { attachments: JSON.stringify(eleven) });
  expect(tooMany.status).toBe(400);
  expect(await errorCode(tooMany)).toBe("message.too_many_attachments");
  expect(await server.db.select().from(schema.voiceClips)).toHaveLength(0);
});

test("what was selected in a file goes only from that file's conversation, and nothing is stored otherwise", async () => {
  const { server, owner, orgId, channelId } = await start();
  const garbled = await send(owner, orgId, channelId, { liveRef: "not json" });
  expect(garbled.status).toBe(400);
  expect(await errorCode(garbled)).toBe("message.live_ref");
  const notFile = await send(owner, orgId, channelId, { liveRef: JSON.stringify({ artifactId: crypto.randomUUID() }) });
  expect(notFile.status).toBe(400);
  expect(await errorCode(notFile)).toBe("message.live_ref");
  expect(await server.db.select().from(schema.voiceClips)).toHaveLength(0);
});
