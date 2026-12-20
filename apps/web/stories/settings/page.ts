import type { StoryObj } from "@storybook/react-vite";
import { rememberPublicUrl } from "@/lib/public-origin";
import { type FakeState, meWithRole } from "../../test/fake-api";
import { screen } from "../app";

type Options = NonNullable<Parameters<typeof screen>[1]>;

/** Me as a member whose one role adds no permission past what everyone has. */
export function asMember(s: FakeState): FakeState {
  meWithRole(s, []);
  return s;
}

/** `screen`, and what a story told the page about the server's public address is forgotten after it. */
export function settingsScreen(path: string, options: Options = {}): StoryObj {
  const story = screen(path, options);
  return {
    ...story,
    beforeEach: () => () => {
      rememberPublicUrl(null);
    },
  };
}
