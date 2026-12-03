/**
 * Metro for a Bun workspace (apps/*, packages/*).
 *
 * - Watches the repo root so the workspace packages (`@agenteschat/client`, `i18n`, `tokens`, `ui`) are
 *   bundled from their TypeScript sources (Bun links them into node_modules; Metro follows the links).
 * - Looks for modules in this app's node_modules first, then the root's.
 * - Hierarchical lookup stays ON: Bun's hoisted layout nests conflicting versions under the package that
 *   needs them (`node_modules/a/node_modules/b`), and turning it off would hand those packages the wrong
 *   version. Expo's monorepo guide no longer asks for `disableHierarchicalLookup` since SDK 52.
 * - React, React Native, React Query and i18next are singletons: the web app may resolve a newer React at the root, while
 *   React Native's renderer needs the exact React this app pins. Every import of them, from any package,
 *   resolves from this app's folder, so the bundle never carries two Reacts.
 */
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
config.resolver.disableHierarchicalLookup = false;
config.resolver.unstable_enablePackageExports = true;

// Libraries with module-level state (contexts, instances): one copy for the app and the shared packages,
// or a hook from one copy can't see the provider of the other ("No QueryClient set").
// Yjs checks its own types with instanceof, so live files (ADR 0196) need one copy of it and of lib0 and y-protocols.
const SINGLETONS = [
  "react",
  "react-native",
  "@tanstack/react-query",
  "react-i18next",
  "i18next",
  "yjs",
  "lib0",
  "y-protocols",
];
const fromApp = path.join(projectRoot, "package.json");

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // lib0's react-native build of its randomness imports a package it doesn't depend on, and the phone has no
  // global `crypto`: Yjs gets `getRandomValues` from expo-crypto instead (ADR 0196 §2).
  if (moduleName === "lib0/webcrypto") {
    return { type: "sourceFile", filePath: path.join(projectRoot, "src/lib/webcrypto.ts") };
  }
  const singleton = SINGLETONS.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));
  if (singleton && context.originModulePath !== fromApp) {
    return context.resolveRequest({ ...context, originModulePath: fromApp }, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

/**
 * Inline requires: an import is required where it is first used instead of when its importer loads, so a launch runs
 * the modules its first screen draws, not every module the layouts and providers import (Expo ships this off).
 * `experimentalImportSupport` stays Expo's default.
 *
 * What still runs in order at launch: side-effect imports (`import "x"`) and calls at a module's top level are never
 * inlined (app/_layout's error handlers and orientation, providers/push's foreground handler, the i18n setup in
 * AppProviders), and the modules below are required as their importer loads:
 * - Metro's own list (React, its JSX runtime, React Native): hot everywhere and loaded at launch anyway.
 * - Gesture Handler, Reanimated and Worklets install their native bindings as they load, which their setup asks to
 *   happen first, before any screen.
 * - expo-router: the entry's own, loaded first anyway, and hot in every screen.
 * Modules with state of their own (`SINGLETONS` above) don't care when they load, only that there is one copy.
 */
const NOT_INLINED = [
  "React",
  "react",
  "react/jsx-dev-runtime",
  "react/jsx-runtime",
  "react-compiler-runtime",
  "react-native",
  "react-native-gesture-handler",
  "react-native-reanimated",
  "react-native-worklets",
  "expo-router",
];
config.transformer.getTransformOptions = async () => ({
  transform: { experimentalImportSupport: true, inlineRequires: true, nonInlinedRequires: NOT_INLINED },
});

module.exports = config;
