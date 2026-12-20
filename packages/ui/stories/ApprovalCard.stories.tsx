import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ApprovalCard } from "../src/components/ApprovalCard";
import { Avatar } from "../src/components/Avatar";
import { Button } from "../src/components/Button";
import { MenuItem, MoreMenu } from "../src/components/Menu";

const actions = (
  <>
    <Button variant="primary" onClick={fn()}>
      Approve merge
    </Button>
    <Button onClick={fn()}>Refuse</Button>
    <Button variant="ghost" onClick={fn()}>
      See diff
    </Button>
  </>
);

const meta = {
  title: "Kit/Status/ApprovalCard",
  component: ApprovalCard,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 560 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    status: "waiting",
    who: (
      <>
        <b>Ada</b> asks for approval
      </>
    ),
    statusLabel: "Waiting for you",
    title: "Merge PR #42 into main",
    detail: "Tool github.merge_pull_request on acme/web. Expires in 23 h.",
    why: "All checks passed and Walter approved the review.",
    actions,
  },
} satisfies Meta<typeof ApprovalCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {};
export const Approved: Story = {
  args: { status: "approved", statusLabel: "Approved by you · now", actions: undefined },
};
export const Refused: Story = {
  args: { status: "refused", statusLabel: "Refused by João · 2 h ago", actions: undefined },
};
export const CompactApproved: Story = {
  name: "Compact, decided",
  args: {
    status: "approved",
    compact: true,
    title: undefined,
    detail: undefined,
    why: undefined,
    actions: undefined,
    statusLabel: "Approved by you · now",
  },
};
export const WithAvatar: Story = {
  name: "With avatar",
  args: { avatar: <Avatar kind="agent" name="Ada" size="sm" /> },
};
export const FromRoutine: Story = {
  name: "Asked by a routine",
  args: { origin: "routine “Friday release”" },
};
export const WithAction: Story = {
  name: "With the action as a block",
  args: {
    title: "Send this email to the Acme customers",
    action: (
      <div style={{ padding: 12, border: "1px solid var(--ac-line, #ccc)", borderRadius: 8 }}>
        <b>To:</b> customers@example.com
        <br />
        <b>Subject:</b> Planned maintenance on Friday
      </div>
    ),
  },
};
export const WithMore: Story = {
  name: "With the more menu",
  args: {
    more: (
      <MoreMenu label="More for Ada">
        <MenuItem>Always approve this</MenuItem>
        <MenuItem>Change when asked</MenuItem>
      </MoreMenu>
    ),
  },
};
export const Wide: Story = { args: { wide: true } };
export const LongText: Story = {
  name: "Long text",
  args: {
    who: (
      <>
        <b>Atlas-the-reporting-agent-of-the-Acme-finance-team</b> asks for approval
      </>
    ),
    statusLabel: "Waiting for you, expires in 23 hours and 59 minutes",
    origin: "routine “Every last business day of the quarter, close the books and notify everyone”",
    title:
      "Merge pull request #4242 “Rewrite the whole billing pipeline and migrate every customer in one go” into main",
    detail: "https://example.com/acme/web/pull/4242/files?w=1&very=long&query=string&that=cannot&break=anywhere",
    why: "Every check passed, Walter and João approved the review, and the deploy window opens in ten minutes, so this is the last moment to merge before Monday.",
  },
};
