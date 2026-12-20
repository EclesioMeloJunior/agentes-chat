import type { Meta, StoryObj } from "@storybook/react-vite";
import { ENG_ID, NOW, ORG_ID, screen } from "../app";

const meta = {
  title: "Web/Work/Unreads",
  parameters: { covers: { route: "/org/$orgId/unreads", files: ["pages/UnreadsPage.tsx"] } },
} satisfies Meta;
export default meta;

const path = `/org/${ORG_ID}/unreads`;

export const WithUnreadChannel: StoryObj = screen(path, {
  state: (s) => {
    for (const c of s.channels)
      if (c.id === ENG_ID)
        Object.assign(c, {
          unreadCount: 3,
          mentionCount: 1,
          lastReadAt: new Date(NOW.getTime() - 90 * 60_000).toISOString(),
        });
    return s;
  },
});

/** Nothing waits and nothing is unread. */
export const AllRead: StoryObj = screen(path, {
  state: (s) => {
    for (const a of s.approvals) a.status = "approved";
    for (const p of s.proposals) p.status = "accepted";
    return s;
  },
});
