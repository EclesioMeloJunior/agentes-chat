import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);

export default defineConfig({
  plugins: [
    {
      name: "app-icons",
      async buildStart() {
        await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
        const logo = readFileSync(resolve("../web/public/favicon.svg"), "utf8");
        for (const size of [16, 32, 48, 128]) {
          const svg = new Resvg(logo, { fitTo: { mode: "width", value: size } });
          this.emitFile({ type: "asset", fileName: `icon-${size}.png`, source: svg.render().asPng() });
          svg.free();
        }
      },
    },
  ],
  build: {
    target: "chrome116",
    modulePreload: false,
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE" || !warning.message.includes("use client")) warn(warning);
      },
      input: { panel: resolve("panel.html"), worker: resolve("src/worker.ts") },
      output: { entryFileNames: "[name].js" },
    },
  },
});
