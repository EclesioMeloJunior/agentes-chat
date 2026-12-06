import { browserOf, osOfUserAgent, osVersionHint } from "@agenteschat/client/lib/problem-report";
import { desktopMachine, desktopPlatform, desktopVersion } from "./desktop";

const DESKTOP_SYSTEMS = { mac: "macOS", windows: "Windows", linux: "Linux" } as const;

/**
 * What every report says about where the app runs (Sentry's `browser`, `os`, `app` and `device` contexts): the
 * browser and its system from the User-Agent, or in the desktop app its own version, the system's as the app says it,
 * and the chip. Unknowns are left out.
 */
export function reportContexts(userAgent: string): Record<string, Record<string, string>> {
  const contexts: Record<string, Record<string, string>> = {};
  const browser = browserOf(userAgent);
  if (browser) contexts.browser = browser;
  const platform = desktopPlatform();
  const { osVersion, arch } = desktopMachine();
  const os = platform ? { name: DESKTOP_SYSTEMS[platform], version: osVersion } : osOfUserAgent(userAgent);
  if (os) contexts.os = os.version ? { name: os.name, version: os.version } : { name: os.name };
  const version = desktopVersion();
  if (version) contexts.app = { app_name: "agentes.chat desktop", app_version: version };
  if (arch) contexts.device = { arch };
  return contexts;
}

/** The system's version where the User-Agent leaves it out and the browser tells it apart, once it has. */
export async function laterOsContext(os: Record<string, string> | undefined): Promise<Record<string, string> | null> {
  if (!os || os.version) return null;
  const version = await osVersionHint();
  return version ? { ...os, version } : null;
}
