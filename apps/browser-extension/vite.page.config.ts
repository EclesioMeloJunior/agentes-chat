import { resolve } from "node:path";
import { defineConfig } from "vite";

// executeScript loads a classic script in the isolated world. Its helpers stay inside one closure.
export default defineConfig({
  build: {
    target: "chrome116",
    emptyOutDir: false,
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE" || !warning.message.includes("use client")) warn(warning);
      },
    },
    copyPublicDir: false,
    lib: { entry: resolve("src/page.ts"), name: "agentesPage", formats: ["iife"], fileName: () => "page.js" },
  },
});
