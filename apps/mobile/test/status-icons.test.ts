import { expect, test } from "bun:test";
import { AGENT_KIND_ICON, AGENT_STATUS_ICONS, LIMIT_ICON } from "@agenteschat/client/lib/presence";
import { iconNames } from "@agenteschat/ui";
import { ICON_NAMES } from "../src/ui/icons.data";

// An agent's line leads with our icon, never an emoji (ADR 0084, addendum of 2026-12-13): both apps draw every one.
test("every icon an agent's line may show is in the web's and the phone's sets", () => {
  const all = new Set<string>([...AGENT_STATUS_ICONS, ...Object.values(AGENT_KIND_ICON), LIMIT_ICON]);
  for (const name of all) {
    expect(ICON_NAMES as readonly string[]).toContain(name);
    expect(iconNames as readonly string[]).toContain(name);
  }
});
