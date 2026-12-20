/**
 * Bundles the agent's start page's script (`runner/assets/start/start.js`) with the agent engine into the one file the
 * page carries, `start.js.txt`. Run after every change to either (`bun run sync:start-page`): the start page's test
 * fails while it is behind.
 */
const dir = `${import.meta.dir}/../runner/assets/start`;

export async function startPageScript(): Promise<string> {
  const built = await Bun.build({ entrypoints: [`${dir}/start.js`], minify: true, format: "iife", target: "browser" });
  const script = await built.outputs[0]?.text();
  if (!script) throw new Error("The start page's script didn't build");
  return script;
}

if (import.meta.main) await Bun.write(`${dir}/start.js.txt`, await startPageScript());
