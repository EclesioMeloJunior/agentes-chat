import type { PageLayout, PageLayoutRequest, PageSnapshot } from "@agenteschat/adapters/page-layout";
import type { ToolContext } from "../tools/types";

/**
 * Who lays a canvas's screens out (ADR 0276 §1): the agent's own browser, on its computer. The live files' tools get
 * one from the browser's tool source; without it (tests, a server without computers) every screen is laid out by
 * the server (ADR 0220 §4).
 */
export interface ScreenRenderer {
  /**
   * The page as the agent's browser draws it, or null when the agent has no browser this can run in (no computer,
   * the browser off for it, a runner before `BROWSER_LAYOUT_PROTOCOL`): the server lays it out then. A layout that
   * ran and failed is null too, with `why` saying what went wrong (for the tool's result).
   */
  layout(
    ctx: ToolContext,
    request: PageLayoutRequest,
  ): Promise<{ layout: PageLayout } | { layout: null; why?: string }>;
  /**
   * The page open in the agent's browser now, as markup (`browser.snapshot`). Throws a `ValidationError` saying why
   * when there is none (no browser, nothing open, a site off its list).
   */
  snapshot(ctx: ToolContext): Promise<PageSnapshot>;
}
