import type { Meta } from "@storybook/react-vite";
import { email } from "./email";

const meta = {
  title: "Email/Workspace",
  tags: ["long-text"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;

export const CalendarInvite = email("calendar_invite");
export const Budget = email("budget");
export const BudgetExhausted = email("budget-exhausted");
export const DiskFull = email("disk_full");
export const DiskFullLast = email("disk_full-last");
export const ApprovalDigest = email("approval_digest");
export const ApprovalDigestMany = email("approval_digest-many");
export const WorkspaceDeleting = email("workspace_deleting");
export const WorkspaceDeletingMember = email("workspace_deleting-member");
export const WorkspaceRestored = email("workspace_restored");
export const ComputerReady = email("computer_ready");
export const ComputerReadyNoAgents = email("computer_ready-no-agents");
