import { expect, test } from "bun:test";
import { ACCESSORIES } from "@agenteschat/ui/agent/engine";
import { auraLayout } from "../src/agent/aura-layout";
import { memberLayout } from "../src/agent/poses";

test("a group member's aura follows its body even when an accessory shifts it", () => {
  for (const size of [22, 30, 36, 40]) {
    for (const accessory of [undefined, ...Object.keys(ACCESSORIES)]) {
      const body = memberLayout(size, accessory);
      const aura = auraLayout(size, size, body);
      expect(aura.side).toBe(body.inner);
      expect(aura.left + aura.box / 2).toBeCloseTo(body.x + body.inner / 2);
      expect(aura.top + aura.box / 2).toBeCloseTo(body.y + body.inner / 2);
    }
  }
});

test("a custom aura on a framed face stays centred", () => {
  const aura = auraLayout(40, 36);
  expect(aura.side).toBe(36);
  expect(aura.left + aura.box / 2).toBe(20);
  expect(aura.top + aura.box / 2).toBe(20);
});
