import { expect, userEvent, within } from "storybook/test";

const page = () => within(document.body);

/** Types the address on the sign-in screen and sends it with Enter; ends on the next step's heading. */
export async function continueWith(email: string, heading?: string | RegExp) {
  const [field] = await page().findAllByRole("textbox", {}, { timeout: 5000 });
  await userEvent.type(field as HTMLElement, `${email}{Enter}`);
  if (heading) await expect(await page().findByRole("heading", { name: heading }, { timeout: 5000 })).toBeVisible();
}
