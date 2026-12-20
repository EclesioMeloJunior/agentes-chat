import type { ControlStatus } from "@agenteschat/adapters/runner-control";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { FakeHost } from "../src/host/fake";
import { desktopWindow } from "./window";

// The island under a MacBook's notch (`src/windows/Notch.tsx`), pictured alone (`story.css` drops the dev frame's
// wallpaper). Black like the hardware in either theme.
const meta = {
  title: "Desktop/Notch",
  tags: ["fixed-size", "one-theme"],
  parameters: { layout: "fullscreen", covers: ["window/notch"] },
} satisfies Meta;
export default meta;

const AT_WORK = "window=notch&scenario=selfhost&mac=ready&requests=0";

/** Agents at work: their count on the wings. */
export const Working: StoryObj = desktopWindow(AT_WORK, { covers: ["notch/working"] });

/** Opened with a click: one row per agent at work. */
export const Open: StoryObj = desktopWindow(AT_WORK, {
  play: async () => {
    document.querySelector<HTMLButtonElement>(".dk-notch__hit")?.click();
  },
});

/**
 * An agent's browser waits for a person to type a code (`handoff`), which the fake runner's status has no word for. The
 * status reaches the notch after its first draw: the island drops for a few seconds.
 */
function asking(host: FakeHost) {
  const runner = [...host.runners.values()][0];
  if (!runner) return;
  const r = runner as unknown as { status(): ControlStatus };
  const status = r.status.bind(runner);
  r.status = () => {
    const now = status();
    const agentId = now.agents?.[0]?.id;
    const handoff = { status: "pending" as const, request: "Type the code sent to the phone" };
    return { ...now, browsers: agentId ? [{ agentId, open: true, host: "bank.example.com", handoff }] : [] };
  };
}

/** The drop: who waits, and for what. */
export const NeedsYouDrop: StoryObj = desktopWindow(AT_WORK, { setup: asking, covers: ["notch/needs"] });

/** Still waiting once the drop is over. */
export const NeedsYou: StoryObj = desktopWindow(AT_WORK, {
  setup: asking,
  play: () => new Promise((ok) => setTimeout(ok, 7000)),
});

/** Every workspace paused while work still goes on. */
export const Paused: StoryObj = desktopWindow(`${AT_WORK}&paused=1`, { covers: ["notch/paused"] });
