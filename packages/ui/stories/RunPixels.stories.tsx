import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import {
  BrowserMark,
  type BrowserPixelKind,
  BrowserStrip,
  CriteriaPixels,
  MonthRuns,
  PlanStrip,
  type PlanStripCell,
  RunKey,
  RunLane,
  RunMark,
  type RunPixel,
  RunStrip,
  SkyStrip,
} from "../src/components/RunPixels";

const row = { display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" } as const;
const NOW = new Date("2026-10-14T13:44:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

// Newest first, as the API sends them.
const MIXED: RunPixel[] = [
  { status: "ok", weight: 0.9 },
  { status: "silent" },
  { status: "failed", weight: 0.5 },
  { status: "ok", weight: 0.3 },
  { status: "skipped" },
  { status: "ok", weight: 1 },
  { status: "ok", weight: 0.6 },
];

const KINDS: BrowserPixelKind[] = ["open", "read", "read", "act", "act", "shot", "act", "failed"];
const CELLS: PlanStripCell[] = ["done", "done", "doing", "waiting", "stopped", "todo", "todo", "dropped"];

const meta = {
  title: "Kit/Pixels/RunPixels",
  component: RunStrip,
  subcomponents: {
    RunLane,
    RunMark,
    RunKey,
    MonthRuns,
    BrowserStrip,
    BrowserMark,
    CriteriaPixels,
    PlanStrip,
    SkyStrip,
  },
  parameters: { layout: "centered" },
  args: { runs: MIXED },
} satisfies Meta<typeof RunStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Strip: Story = {};
export const StripEmpty: Story = { name: "Strip: empty", args: { runs: [] } };
export const StripRunning: Story = { name: "Strip: running", args: { running: true } };
export const StripFull: Story = {
  name: "Strip: more runs than slots",
  args: { runs: [...MIXED, ...MIXED, ...MIXED], slots: 14 },
};
export const StripColors: Story = {
  name: "Strip: agent colors",
  render: (args) => (
    <div style={{ display: "grid", gap: 10 }}>
      {(["sky", "violet", "rose", "amber", "green", "teal", "graphite", "#d4a017"] as const).map((color) => (
        <RunStrip key={color} {...args} color={color} />
      ))}
    </div>
  ),
};
export const StripWithBars: Story = {
  name: "Strip: runs as buttons",
  args: {
    bar: (index) => ({ label: `Run ${index + 1}`, tip: `Run ${index + 1} · Oct 14, 13:44`, onPick: fn() }),
  },
};
export const Lane: Story = {
  render: () => (
    <div style={{ width: "min(420px, 100vw - 32px)" }}>
      <RunLane
        from={at(-24)}
        to={at(24)}
        now={NOW}
        past={[
          { status: "ok", weight: 0.8, at: at(-20) },
          { status: "failed", weight: 0.4, at: at(-12) },
          { status: "skipped", at: at(-6) },
          { status: "ok", weight: 0.3, at: at(-1) },
        ]}
        future={[at(4), at(10), at(18)]}
      />
    </div>
  ),
};
export const LaneRunning: Story = {
  name: "Lane: running",
  render: () => (
    <div style={{ width: "min(420px, 100vw - 32px)" }}>
      <RunLane
        from={at(-24)}
        to={at(24)}
        now={NOW}
        past={[{ status: "ok", weight: 0.8, at: at(-20) }]}
        future={[at(10)]}
        running
        color="violet"
        eyes="dots"
      />
    </div>
  ),
};
export const LaneNothingNext: Story = {
  name: "Lane: nothing next",
  render: () => (
    <div style={{ width: "min(420px, 100vw - 32px)" }}>
      <RunLane from={at(-24)} to={at(24)} now={NOW} past={[]} future={[]} />
    </div>
  ),
};
export const MarksAndKeys: Story = {
  name: "Marks and keys",
  render: () => (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={row}>
        {(["ok", "silent", "failed", "skipped", "next"] as const).map((status) => (
          <span key={status} style={row}>
            <RunMark status={status} />
            <RunKey status={status} />
            <span>{status}</span>
          </span>
        ))}
      </div>
    </div>
  ),
};
export const Month: Story = {
  render: () => (
    <div style={{ width: "min(420px, 100vw - 32px)" }}>
      <MonthRuns
        days={31}
        today={14}
        perDay={[
          { day: 1, runs: 3, failed: 0 },
          { day: 2, runs: 12, failed: 2 },
          { day: 5, runs: 1, failed: 0 },
          { day: 9, runs: 24, failed: 0 },
          { day: 13, runs: 6, failed: 1 },
          { day: 14, runs: 2, failed: 0 },
        ]}
      />
    </div>
  ),
};
export const MonthQuiet: Story = {
  name: "Month: no runs",
  render: () => (
    <div style={{ width: "min(420px, 100vw - 32px)" }}>
      <MonthRuns days={30} today={10} perDay={[]} />
    </div>
  ),
};
export const BrowserSteps: Story = {
  name: "Browser steps",
  render: () => (
    <div style={{ display: "grid", gap: 12 }}>
      <BrowserStrip kinds={KINDS} />
      <BrowserStrip kinds={KINDS} rows={7} color="teal" />
      <BrowserStrip kinds={["open"]} />
      <div style={row}>
        {(["open", "read", "act", "shot", "failed"] as const).map((kind) => (
          <span key={kind} style={row}>
            <BrowserMark kind={kind} />
            <span>{kind}</span>
          </span>
        ))}
      </div>
    </div>
  ),
};
export const Criteria: Story = {
  render: () => (
    <div style={{ display: "grid", gap: 10 }}>
      <CriteriaPixels done={[true, true, false, false, true]} color="amber" />
      <CriteriaPixels done={[true, false, false]} />
      <CriteriaPixels done={[false, false, false, false]} color="sky" />
      <CriteriaPixels done={Array.from({ length: 24 }, (_, i) => i % 3 !== 0)} color="green" />
    </div>
  ),
};
export const Plan: Story = {
  render: () => (
    <div style={{ display: "grid", gap: 12 }}>
      <PlanStrip
        cells={CELLS}
        label="2 of 8 items done"
        titles={["Draft", "Review", "Push · running", "Waiting for Walter", "Stopped", "Test", "Ship", null]}
      />
      <PlanStrip cells={["todo"]} label="0 of 1 item done" color="violet" />
      <PlanStrip cells={Array.from({ length: 40 }, (_, i) => (i < 25 ? "done" : "todo"))} label="25 of 40 items done" />
    </div>
  ),
};
export const SkyStrips: Story = {
  name: "Sky strip",
  render: () => (
    <div style={{ display: "grid", gap: 12, width: "min(360px, 100vw - 32px)" }}>
      <SkyStrip moving={false} />
      <SkyStrip color="violet" moving={false} />
      <SkyStrip color="violet" muted moving={false} />
    </div>
  ),
};
