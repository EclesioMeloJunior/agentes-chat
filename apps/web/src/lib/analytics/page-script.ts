/** Tells the extra script that analytics went off or on (`detail.on`). */
export const PAGE_SCRIPT_EVENT = "productanalytics";

/** Never added, or added and last told on or off. */
let told: "absent" | "on" | "off" = "absent";

/**
 * The extra analytics script (`ANALYTICS_WEB_SCRIPT_URL`, ADR 0274): added once, for a signed-in person with analytics
 * on, on a workspace's page. After that it gets `PAGE_SCRIPT_EVENT` whenever that changes.
 */
export function settlePageScript(url: string | null, on: boolean, inWorkspace: boolean) {
  if (!url) return;
  if (told === "absent") {
    if (!on || !inWorkspace) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = url;
    document.head.append(script);
    told = "on";
    return;
  }
  const next = on ? "on" : "off";
  if (told === next) return;
  told = next;
  window.dispatchEvent(new CustomEvent(PAGE_SCRIPT_EVENT, { detail: { on } }));
}
