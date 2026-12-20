import { expect, test } from "bun:test";
import { contrastOf } from "@agenteschat/ui/agent/engine";
import { WALLPAPER_LIFT } from "@agenteschat/ui/sky/wallpaper";
import { bubbleFill, bubbleInk, incomingFill } from "../../src/features/chat/logic";
import { appColors } from "../../src/ui/palette";

for (const scheme of ["light", "dark"] as const) {
  test(`neutral bubbles invert with the ${scheme} theme, regardless of the agent`, () => {
    const colors = appColors(scheme);
    const mine = bubbleFill("sky", "ink", colors, scheme === "dark");
    expect(mine).toBe(colors.action);
    expect(mine).toBe(bubbleFill("green", "ink", colors, scheme === "dark"));
    const ink = bubbleInk("ink", colors);
    expect(ink).toBe(colors.onAction);
    expect(contrastOf(ink ?? colors.ink, mine)).toBeGreaterThan(7);
    const theirs = incomingFill(colors, scheme);
    expect(theirs).toBe(scheme === "dark" ? colors.raised2 : colors.sunken);
    expect(contrastOf(colors.ink, theirs)).toBeGreaterThan(7);
    expect(incomingFill(colors, scheme, true)).toBe(WALLPAPER_LIFT[scheme]);
  });
}
