import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useEffect } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { WindowButtons, type WindowButtonsWords } from "../src/components/WindowButtons";

const words: WindowButtonsWords = {
  minimize: "Minimize",
  maximize: "Maximize",
  restore: "Restore",
  close: "Close",
};

/**
 * The top of a window as the desktop app on Windows lays it out: the title bar's 48 on the sidebar's paper. The
 * buttons hold to the window's corner (`position: fixed`); the bar's transform makes it their window here.
 */
function TitleBar({ children }: { children: ReactNode }) {
  return (
    <div style={{ position: "relative", width: 720, maxWidth: "100%", height: 48, background: "var(--side)" }}>
      <div style={{ position: "absolute", inset: 0, transform: "translateZ(0)" }}>{children}</div>
    </div>
  );
}

/** The same top over a sky of the page's own (the desktop app's first run): the deep blue at the sky's top. */
function OnSky({ children }: { children: ReactNode }) {
  return (
    <div style={{ position: "relative", width: 720, maxWidth: "100%", height: 48, background: "#2468dc" }}>
      <div style={{ position: "absolute", inset: 0, transform: "translateZ(0)" }}>{children}</div>
    </div>
  );
}

/** The app says the pointer is on its Snap Layouts zone over the middle button (`html[data-snap]`). */
function Snap({ state, children }: { state: "hover" | "press"; children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.snap = state;
    return () => {
      delete document.documentElement.dataset.snap;
    };
  }, [state]);
  return children;
}

const meta = {
  title: "Kit/Actions/WindowButtons",
  component: WindowButtons,
  parameters: { layout: "padded" },
  args: { words, onMinimize: fn(), onMaximize: fn(), onClose: fn() },
  decorators: [
    (Story) => (
      <TitleBar>
        <Story />
      </TitleBar>
    ),
  ],
} satisfies Meta<typeof WindowButtons>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const bar = within(canvasElement);
    await userEvent.click(bar.getByRole("button", { name: "Maximize" }));
    await expect(args.onMaximize).toHaveBeenCalled();
  },
};
export const Maximized: Story = { args: { maximized: true } };
export const Inactive: Story = { name: "Another window in front", args: { inactive: true } };
export const MinimizeHover: Story = {
  name: "Minimize under the pointer",
  parameters: { pseudo: { hover: [".ac-winbtn:first-child"] } },
};
export const CloseHover: Story = {
  name: "Close under the pointer",
  parameters: { pseudo: { hover: [".ac-winbtn--close"] } },
};
export const ClosePressed: Story = {
  name: "Close held down",
  parameters: { pseudo: { hover: [".ac-winbtn--close"], active: [".ac-winbtn--close"] } },
};
export const SnapZone: Story = {
  name: "Snap Layouts zone under the pointer",
  decorators: [
    (Story) => (
      <Snap state="hover">
        <Story />
      </Snap>
    ),
  ],
};
export const OnTheSky: Story = {
  name: "Over a sky",
  args: { onDark: true },
  decorators: [
    (Story) => (
      <OnSky>
        <Story />
      </OnSky>
    ),
  ],
};
export const OnTheSkyMinimizeHover: Story = {
  name: "Over a sky, minimize under the pointer",
  args: { onDark: true },
  decorators: [
    (Story) => (
      <OnSky>
        <Story />
      </OnSky>
    ),
  ],
  parameters: { pseudo: { hover: [".ac-winbtn:first-child"] } },
};
export const OnTheSkyInactive: Story = {
  name: "Over a sky, another window in front",
  args: { onDark: true, inactive: true },
  decorators: [
    (Story) => (
      <OnSky>
        <Story />
      </OnSky>
    ),
  ],
};
export const SnapZonePressed: Story = {
  name: "Snap Layouts zone held down",
  args: { maximized: true },
  decorators: [
    (Story) => (
      <Snap state="press">
        <Story />
      </Snap>
    ),
  ],
};
