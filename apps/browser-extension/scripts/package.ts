import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BROWSER_EXTENSION_FILE, BROWSER_EXTENSION_PATH } from "@agenteschat/client/lib/browser-extension";
import { zip } from "../../../packages/engine/src/zip";

// Only the extension build output belongs in the public archive.
const dir = resolve(import.meta.dir, "../dist");
const files = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => {
    const path = resolve(entry.parentPath, entry.name);
    return [path.slice(dir.length + 1).replaceAll("\\", "/"), readFileSync(path)] as [string, Uint8Array];
  });
const archive = resolve(import.meta.dir, "../.data", BROWSER_EXTENSION_FILE);
const bytes = zip(files, { store: (path) => /\.(png|woff2)$/.test(path) });
await Bun.write(archive, bytes);
// Vite serves public/ in development and copies it into the web build verbatim.
await Bun.write(join(import.meta.dir, "../../web/public", BROWSER_EXTENSION_PATH), bytes);
console.log(archive);
