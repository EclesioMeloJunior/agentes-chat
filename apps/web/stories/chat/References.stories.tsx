import type { ApiClient, Message } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import type { FakeState } from "../../test/fake-api";
import { ADA_ID, ENG_ID, ORG_ID, screen } from "../app";
import { said } from "./said";

const meta = {
  title: "Web/Chat/References",
  parameters: {
    covers: {
      route: "/org/$orgId/c/$channelId",
      files: ["chat/ChannelRef.tsx", "components/blocks/LiveBlock.tsx"],
    },
  },
} satisfies Meta;
export default meta;

const ENG = `/org/${ORG_ID}/c/${ENG_ID}`;
const DESIGN_ID = "00000000-0000-4000-8000-0000000000d1";
const page = () => within(document.body);

/** João points to two channels: #general, which Walter is in, and #design, which he isn't. */
const withRefs = (s: FakeState) => {
  s.channels.push({
    id: DESIGN_ID,
    name: "design",
    topic: "Mockups, reviews and the design system",
    visibility: "public",
    isMember: false,
    createdAt: "2026-09-01T10:00:00.000Z",
  });
  s.channelMembers[DESIGN_ID] = [
    { type: "person", id: "u-joao" },
    { type: "agent", id: ADA_ID },
  ];
  s.messages.push(
    said("ref-1", { type: "person", id: "u-joao" }, "The rollout notes are in #general, the mockups in #design.", 2),
  );
  return s;
};

/** From the keyboard, as a hover card would close once the pointer leaves: Down moves into the card. */
const openCard = (name: string) => async () => {
  const [link] = await page().findAllByRole("link", { name: `Channel #${name}` }, { timeout: 5000 });
  (link as HTMLElement).focus();
  await userEvent.keyboard("{ArrowDown}");
  await page().findByRole("dialog", { name: `About #${name}` }, { timeout: 5000 });
};

/** A channel's card: its topic, who is in it, and Open. */
export const ChannelCard: StoryObj = screen(ENG, { state: withRefs, play: openCard("general") });

/** A channel the viewer is not in: Join beside Open. */
export const ChannelCardToJoin: StoryObj = screen(ENG, { state: withRefs, play: openCard("design") });

/** A block Ada made in the conversation: the parts it draws, Open large and its More menu. */
const withBlock = () => {
  let seeded: FakeState | undefined;
  return {
    state: (s: FakeState) => {
      seeded = s;
      return s;
    },
    prepare: async (api: ApiClient) => {
      const block = await api.artifacts.create(ORG_ID, {
        title: "Launch budget",
        channelId: ENG_ID,
        content: {
          kind: "block",
          subtitle: "Pick where it goes",
          spec: {
            parts: [
              { type: "choice", name: "channel", label: "Channel", options: ["Email", "Search ads", "Social"] },
              {
                type: "stats",
                items: [
                  { type: "stat", label: "Budget", value: 4800, format: "int", unit: "USD" },
                  { type: "stat", label: "Spent", value: 1250, format: "int", unit: "USD" },
                  { type: "stat", label: "Weeks left", value: 3, format: "int" },
                ],
              },
            ],
            send: { label: "Send the pick", text: "Go with {channel}", needs: ["channel"] },
          },
        },
      });
      seeded?.messages.push(
        said("block-1", { type: "agent", id: ADA_ID }, "Here is the budget, pick where it goes.", 1, {
          agentRunId: "r-block",
          meta: { artifacts: [{ id: block.id, version: 1 }] },
        } as Partial<Message>),
      );
    },
  };
};

export const Block: StoryObj = screen(ENG, {
  ...withBlock(),
  play: async () => {
    await page().findByRole("region", { name: "Launch budget" }, { timeout: 5000 });
  },
});

export const BlockMenu: StoryObj = screen(ENG, {
  ...withBlock(),
  play: async () => {
    const block = await page().findByRole("region", { name: "Launch budget" }, { timeout: 5000 });
    await userEvent.click(within(block).getByRole("button", { name: "More" }));
    await page().findByRole("menu", {}, { timeout: 5000 });
  },
});
