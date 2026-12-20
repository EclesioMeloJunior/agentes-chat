import { afterAll, expect, test } from "bun:test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, seal } from "./seal";

const dir = mkdtempSync(join(tmpdir(), "catalog-seal-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const pair = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

test("sealed with the public key, opened only with its private key, byte for byte", () => {
  const { publicKey, privateKey } = pair();
  const picture = randomBytes(70_000);
  mkdirSync(join(dir, "in/pictures"), { recursive: true });
  writeFileSync(join(dir, "in/manifest.json"), '{"version":1}');
  writeFileSync(join(dir, "in/pictures/ab12.png"), picture);
  writeFileSync(join(dir, "in/empty.txt"), "");

  expect(seal(join(dir, "in"), join(dir, "pictures.sealed"), publicKey)).toBe(3);
  const sealed = readFileSync(join(dir, "pictures.sealed"));
  expect(sealed.includes(Buffer.from("manifest.json"))).toBe(false);
  expect(sealed.includes(picture.subarray(0, 64))).toBe(false);

  expect(open(join(dir, "pictures.sealed"), join(dir, "out"), privateKey)).toBe(3);
  expect(readFileSync(join(dir, "out/pictures/ab12.png")).equals(picture)).toBe(true);
  expect(readFileSync(join(dir, "out/manifest.json"), "utf8")).toBe('{"version":1}');
  expect(readFileSync(join(dir, "out/empty.txt"), "utf8")).toBe("");

  expect(() => open(join(dir, "pictures.sealed"), join(dir, "wrong"), pair().privateKey)).toThrow();
  sealed[sealed.length - 20] = (sealed[sealed.length - 20] as number) ^ 1;
  writeFileSync(join(dir, "tampered.sealed"), sealed);
  expect(() => open(join(dir, "tampered.sealed"), join(dir, "tampered"), privateKey)).toThrow();
});

test("the repository's public key seals", () => {
  const key = readFileSync(join(import.meta.dir, "pictures-public.pem"), "utf8");
  mkdirSync(join(dir, "one"), { recursive: true });
  writeFileSync(join(dir, "one/a.png"), "x");
  expect(seal(join(dir, "one"), join(dir, "one.sealed"), key)).toBe(1);
});
