import { expect, test } from "bun:test";
import { browserCommand, browserSite, DEVICE_LIMITS } from "../src/browser-device";

test("personal browser sites are web pages, the agent's allowlist matches whole hosts", () => {
  for (const url of [
    "data:text/plain,hello",
    "javascript:alert(1)",
    "chrome://settings",
    "file:///etc",
    "https://me:secret@example.com/",
    "https://",
    "https://*/",
    "https://%2a.example.com",
    "https://exam\nple.com",
    "https://site.example.com\\@example.com",
    "about:blank",
  ]) {
    expect(browserSite(url)).toBeNull();
  }
  const domains = ["*.example.com", "example.org"];
  expect(browserSite("https://example.com/home", domains)?.origin).toBe("https://example.com");
  expect(browserSite("http://shop.EXAMPLE.COM:3000/", domains)?.origin).toBe("http://shop.example.com:3000");
  expect(browserSite("https://foo.example.org", domains)).toBeNull();
  expect(browserSite("https://badexample.com/", domains)).toBeNull();
  expect(browserSite("https://example.com.evil.example/", domains)).toBeNull();
  expect(browserSite("http://localhost:8080")?.port).toBe("8080");
});

test("a page action is closed over known verbs, handles, keys and limits", () => {
  const at = { tab: "first", ref: "view-2" };
  expect(browserCommand({ ...at, action: "click", code: "extra" })).toEqual({ ...at, action: "click" });
  expect(browserCommand({ ...at, action: "press", key: "Enter" })).toMatchObject({ key: "Enter" });
  expect(browserCommand({ ...at, action: "fill", text: "" })).toMatchObject({ text: "" });
  for (const value of [
    null,
    { action: "eval" },
    { action: "open", url: "file:///" },
    { action: "read" },
    { ...at, action: "scroll", pixels: 0.1 },
    { ...at, action: "press", key: "Ctrl+V" },
    { ...at, action: "click", ref: "#send" },
    { ...at, action: "fill", text: "A".repeat(DEVICE_LIMITS.input + 1) },
  ]) {
    expect(browserCommand(value)).toBeNull();
  }
});

test("a personal browser command can request a critical review but cannot mark an action safe", () => {
  const click = { action: "click", tab: "one", ref: "control" } as const;
  for (const risk of ["payment", "access", "destruction", "disclosure"] as const) {
    expect(browserCommand({ ...click, risk, approved: true })).toEqual({ ...click, risk });
  }
  for (const risk of [false, "safe", "off", "", null, ["access"]])
    expect(browserCommand({ ...click, risk })).toBeNull();
  expect(browserCommand({ ...click, skipApproval: true })).toEqual(click);
});
