import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

import { accentSky } from "@agenteschat/tokens/accent";
import { cleanup } from "@testing-library/react";
import { bodyTones, DEFAULT_SKY, drawnKey, gradientOf, setSkyColors } from "../src/agent/engine.js";
import { workspaceSky } from "../src/sky/accent";

const PURPLE = accentSky("#7c3aed");

afterEach(() => {
  setSkyColors(null);
  cleanup();
});

describe("drawings keyed by what `sky` draws as, not by its name (ADR 0193)", () => {
  test("drawnKey: `sky` and no color follow the accent; any other color is itself", () => {
    const before = drawnKey("sky");
    expect(drawnKey(undefined)).toBe(before);
    setSkyColors(PURPLE);
    expect(drawnKey("sky")).not.toBe(before);
    expect(drawnKey("sky")).toBe(PURPLE.join());
    expect(drawnKey("rose")).toBe("rose");
    expect(drawnKey("#123456")).toBe("#123456");
  });

  test("a pair is drawn as is", () => {
    expect(gradientOf(PURPLE)).toEqual(PURPLE);
    setSkyColors(PURPLE);
    expect(bodyTones(PURPLE)).toEqual(bodyTones("sky"));
  });

  test("a workspace's own sky: its accent's pair, or the default blue, whatever workspace is active", () => {
    setSkyColors(accentSky("#f97316"));
    expect(workspaceSky(null)).toEqual(DEFAULT_SKY);
    expect(workspaceSky(undefined)).toEqual(DEFAULT_SKY);
    expect(workspaceSky("not a color")).toEqual(DEFAULT_SKY);
    expect(workspaceSky("#7C3AED")).toEqual(PURPLE);
  });
});
