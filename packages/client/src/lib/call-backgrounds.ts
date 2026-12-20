/**
 * What a person's camera shows behind them in a call, chosen on this device and kept for the next call: nothing, the
 * room blurred a little or a lot, or one of the product's own pictures (the agents' pixel world, painted on the
 * device, never a file). The person is cut out on the device itself; nothing of it goes anywhere else.
 */
export type CallBackground =
  | { id: "off"; kind: "off" }
  | { id: "blur-light" | "blur-strong"; kind: "blur"; radius: number }
  | { id: "sky" | "night" | "dusk" | "meadow" | "agents" | "agents-night"; kind: "art" };

export const CALL_BACKGROUNDS: readonly CallBackground[] = [
  { id: "off", kind: "off" },
  { id: "blur-light", kind: "blur", radius: 5 },
  { id: "blur-strong", kind: "blur", radius: 16 },
  { id: "sky", kind: "art" },
  { id: "night", kind: "art" },
  { id: "dusk", kind: "art" },
  { id: "meadow", kind: "art" },
  { id: "agents", kind: "art" },
  { id: "agents-night", kind: "art" },
];

/** Where this device keeps its choice. */
export const CALL_BACKGROUND_KEY = "agentes.call.background";

/** A kept choice, or off for anything this version doesn't know. */
export const callBackgroundOf = (id: string | null | undefined): CallBackground =>
  CALL_BACKGROUNDS.find((b) => b.id === id) ?? (CALL_BACKGROUNDS[0] as CallBackground);
