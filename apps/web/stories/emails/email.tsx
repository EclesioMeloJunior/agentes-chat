import type { StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

/**
 * An email as the server sends it: `scripts/catalog/emails.ts` renders every one with the server's code before the
 * catalog is built, and the story loads that file in the story's language. A frame keeps the catalog's styles out,
 * and its `color-scheme` is what a dark mail app gives it: the email's own `prefers-color-scheme: dark` design.
 */
export function email(id: string): StoryObj {
  return {
    loaders: [
      async ({ globals }) => {
        const file = `emails/${globals.locale ?? "en"}/${id}.html`;
        const answer = await fetch(file);
        if (!answer.ok) throw new Error(`${file}: ${answer.status}. Run bun scripts/catalog/emails.ts first.`);
        return { html: await answer.text() };
      },
    ],
    render: (_, { loaded, globals }) => <EmailFrame html={loaded.html} dark={globals.theme === "dark"} />,
    play: async ({ canvasElement }) => {
      await waitFor(() => expect(canvasElement.querySelector("iframe[data-ready]")).not.toBeNull(), {
        timeout: 10_000,
      });
    },
  };
}

function EmailFrame({ html, dark }: { html: string; dark: boolean }) {
  return (
    <iframe
      title="Email"
      srcDoc={html}
      // At least the window's height: an email with no background of its own (a feedback) never shows the catalog's
      // page under it.
      style={{ display: "block", width: "100%", minHeight: "100vh", border: 0, colorScheme: dark ? "dark" : "light" }}
      // As tall as the email, once its pictures and font are in: a mail app shows it whole.
      onLoad={async (e) => {
        const frame = e.currentTarget;
        const doc = frame.contentDocument;
        if (!doc) return;
        await Promise.all([...doc.images].map((img) => img.decode().catch(() => undefined)));
        await doc.fonts.ready;
        frame.style.height = `${doc.documentElement.scrollHeight}px`;
        frame.dataset.ready = "";
      }}
    />
  );
}
