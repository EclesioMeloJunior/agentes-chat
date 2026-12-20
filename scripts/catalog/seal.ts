/**
 * Packs a folder into one file only the holder of the private key can open: a random AES-256-GCM key encrypts the
 * packed files, RSA-OAEP (SHA-256) with the public key encrypts that key. The only form pictures leave CI in.
 *
 *   bun scripts/catalog/seal.ts seal --in <dir> --out <file> [--key scripts/catalog/pictures-public.pem]
 *   bun scripts/catalog/seal.ts open --in <file> --out <dir> --key <private pem>
 *
 * The file: "CATSEAL1", the wrapped key's length (2 bytes) and the wrapped key, a 12-byte IV, the encrypted files,
 * and the 16-byte GCM tag. Packed, each file is its path's length (4 bytes), its path, its size (8 bytes), its bytes.
 */
import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const MAGIC = Buffer.from("CATSEAL1");
const IV = 12;
const TAG = 16;
const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" } as const;

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join("/"))
    .sort();

export function seal(inDir: string, outFile: string, publicPem: string) {
  const key = randomBytes(32);
  const iv = randomBytes(IV);
  const wrapped = publicEncrypt({ key: createPublicKey(publicPem), ...OAEP }, key);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  mkdirSync(dirname(outFile), { recursive: true });
  const fd = openSync(outFile, "w");
  try {
    writeSync(fd, Buffer.concat([MAGIC, length, wrapped, iv]));
    const files = filesIn(inDir);
    // ponytail: one file at a time in memory; stream each in chunks if a single picture ever nears the runner's memory.
    for (const file of files) {
      const path = Buffer.from(file);
      const bytes = readFileSync(join(inDir, file));
      const head = Buffer.alloc(4 + path.length + 8);
      head.writeUInt32BE(path.length);
      path.copy(head, 4);
      head.writeBigUInt64BE(BigInt(bytes.length), 4 + path.length);
      writeSync(fd, cipher.update(head));
      writeSync(fd, cipher.update(bytes));
    }
    writeSync(fd, cipher.final());
    writeSync(fd, cipher.getAuthTag());
    return files.length;
  } finally {
    closeSync(fd);
  }
}

export function open(inFile: string, outDir: string, privatePem: string) {
  const sealed = readFileSync(inFile);
  if (!sealed.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${inFile} is not a sealed folder`);
  let at = MAGIC.length;
  const wrappedLength = sealed.readUInt16BE(at);
  at += 2;
  const key = privateDecrypt({ key: createPrivateKey(privatePem), ...OAEP }, sealed.subarray(at, at + wrappedLength));
  at += wrappedLength;
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(at, at + IV));
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG));
  // Nothing is written before the tag checks out.
  const packed = Buffer.concat([decipher.update(sealed.subarray(at + IV, sealed.length - TAG)), decipher.final()]);
  const root = resolve(outDir);
  let files = 0;
  for (let p = 0; p < packed.length; files++) {
    const pathLength = packed.readUInt32BE(p);
    const path = packed.subarray(p + 4, p + 4 + pathLength).toString();
    const size = Number(packed.readBigUInt64BE(p + 4 + pathLength));
    const start = p + 4 + pathLength + 8;
    const target = resolve(root, path);
    if (!target.startsWith(root + sep)) throw new Error(`A sealed path leaves the folder: ${path}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, packed.subarray(start, start + size));
    p = start + size;
  }
  return files;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { in: { type: "string" }, out: { type: "string" }, key: { type: "string" } },
  });
  const [command] = positionals;
  if (!values.in || !values.out || (command !== "seal" && command !== "open") || (command === "open" && !values.key)) {
    throw new Error(
      "Usage: seal.ts seal --in <dir> --out <file> [--key <public pem>] | seal.ts open --in <file> --out <dir> --key <private pem>",
    );
  }
  if (command === "seal") {
    const files = seal(
      values.in,
      values.out,
      readFileSync(values.key ?? join(import.meta.dir, "pictures-public.pem"), "utf8"),
    );
    console.log(`Sealed ${files} files into ${values.out}`);
  } else {
    const files = open(values.in, values.out, readFileSync(values.key as string, "utf8"));
    console.log(`Opened ${files} files into ${values.out}`);
  }
}
