import { expect, test } from "bun:test";
import { parseAccounts } from "../src/machine-protocol";

const ID = "0193eeee-0000-7000-8000-000000000001";

test("hello.accounts: why an account was signed out is checked, and dropped while it reads signed in", () => {
  const signedOut = {
    at: "2026-12-04T10:00:00Z",
    by: "task",
    httpStatus: 401,
    cause: "auth_rejected",
    said: `OAuth\u0007 token has been revoked ${"x".repeat(500)}`,
    retried: true,
  };
  const [out] = parseAccounts([{ id: ID, kind: "claude_code", loggedIn: false, signedOut }]);
  expect(out?.signedOut).toMatchObject({
    at: "2026-12-04T10:00:00.000Z",
    by: "task",
    httpStatus: 401,
    cause: "auth_rejected",
    retried: true,
  });
  expect(out?.signedOut?.said).toStartWith("OAuth  token has been revoked");
  expect(out?.signedOut?.said?.length).toBe(300);
  const odd = { at: "yesterday", by: "probe", httpStatus: 9000, cause: "nope", retried: "yes" };
  expect(parseAccounts([{ id: ID, kind: "claude_code", loggedIn: false, signedOut: odd }])[0]?.signedOut).toBe(
    undefined,
  );
  expect(
    parseAccounts([{ id: ID, kind: "claude_code", loggedIn: false, signedOut: { ...odd, at: signedOut.at } }])[0]
      ?.signedOut,
  ).toEqual({ at: "2026-12-04T10:00:00.000Z", retried: false });
  expect(parseAccounts([{ id: ID, kind: "claude_code", loggedIn: true, signedOut }])[0]?.signedOut).toBe(undefined);
});
