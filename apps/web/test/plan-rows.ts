import { act, fireEvent, within } from "@testing-library/react";
import { screen, settle } from "./render";

/** A usage list row's columns as one line ("Ada · 30% · 4,5 mi tokens"): its cells' words, joined. */
export const shareRow = (row: Element) =>
  [...row.children]
    .map((cell) => cell.textContent?.replaceAll(" ", " "))
    .filter(Boolean)
    .join(" · ");

/** A usage list's label, without the window's name over its shares column. */
export const shareLabel = (label: Element) => label.firstElementChild?.textContent;

/** Opens an account's "Detalhes" (a native `<details>`) as a click on its summary would. */
export function openDetails(within: Element) {
  const details = within.querySelector("details.plan-details") as HTMLDetailsElement;
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
}

/** IA e uso opens on Uso (ADR 0296): its tab, clicked again. */
export async function usageTab() {
  await act(async () => fireEvent.mouseDown(screen().getByRole("tab", { name: "Uso" }), { button: 0 }));
  await settle(4);
}

/** IA e uso's Contas de IA: the accounts, their permissions and order. */
export async function accountsTab() {
  await act(async () => fireEvent.mouseDown(screen().getByRole("tab", { name: "Contas de IA" }), { button: 0 }));
  await settle(4);
}

/** "Ordem de uso" from the ⋯ in the header of Contas de IA's page: its dialog. */
export async function openOrder() {
  const head = document.querySelector(".settings__head-acts") as HTMLElement;
  const more = within(head).getByRole("button", { name: "Mais opções" });
  more.focus();
  await act(async () => {
    fireEvent.keyDown(more, { key: "Enter" });
    fireEvent.keyUp(more, { key: "Enter" });
  });
  await settle(2);
  await act(async () =>
    fireEvent.click(within(screen().getByRole("menu")).getByRole("menuitem", { name: "Ordem de uso" })),
  );
  await settle(4);
  return screen().getByRole("dialog", { name: "Ordem de uso" });
}
