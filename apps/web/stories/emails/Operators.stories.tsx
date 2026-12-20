import type { Meta } from "@storybook/react-vite";
import { email } from "./email";

const meta = {
  title: "Email/Operators",
  tags: ["long-text"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;

export const SupportReply = email("support_reply");
export const SupportReplyWritten = email("support_reply-written");
export const AutonomyReport = email("autonomy_report");
export const AutonomyReportQuiet = email("autonomy_report-quiet");
export const Feedback = email("feedback");
export const FeedbackAboutAMessage = email("feedback-about");
