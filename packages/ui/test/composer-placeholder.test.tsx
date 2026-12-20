import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

import { cleanup, render, screen } from "@testing-library/react";
import { Composer } from "../src/components/Composer";

afterEach(cleanup);

const box = () => (
  <Composer
    value=""
    onChange={() => {}}
    onSend={() => {}}
    label="Mensagem para #geral"
    placeholder="Mensagem para #geral · use @ para chamar um agente"
    sendLabel="Enviar"
  />
);

/** A box `width` px wide, its text laid out `char` px a character. */
function sized(width: number, char = 8) {
  const proto = HTMLElement.prototype;
  const rect = spyOn(proto, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const w = this.tagName === "SPAN" ? (this.textContent ?? "").length * char : 0;
    return { x: 0, y: 0, top: 0, left: 0, right: w, bottom: 0, width: w, height: 0, toJSON: () => ({}) } as DOMRect;
  });
  // What a canvas says: it knows nothing of the app's font-size-adjust, which draws the words bigger.
  const pen = spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ font: "", measureText: (text: string) => ({ width: text.length * char * 0.92 }) }) as never,
  );
  const was = Object.getOwnPropertyDescriptor(proto, "clientWidth");
  Object.defineProperty(proto, "clientWidth", { configurable: true, get: () => width });
  return () => {
    rect.mockRestore();
    pen.mockRestore();
    if (was) Object.defineProperty(proto, "clientWidth", was);
  };
}

describe("the composer's placeholder", () => {
  test("whole when it fits on one line; in a narrow box (a phone, a task's panel), without the tip after its ·", () => {
    // 50 characters: 400px of text.
    const wide = sized(600);
    render(box());
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(
      "Mensagem para #geral · use @ para chamar um agente",
    );
    cleanup();
    wide();
    const narrow = sized(300);
    render(box());
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("Mensagem para #geral");
    narrow();
  });

  test("measured in the box's own type: words a canvas calls narrow enough still lose the tip when they aren't", () => {
    // 50 characters: 400px laid out, 368px to a canvas, in a 390px box. The probe leaves nothing behind.
    const tight = sized(390);
    render(box());
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("Mensagem para #geral");
    expect(document.body.querySelector("span[style*='hidden']")).toBeNull();
    tight();
  });

  test("words that end flush with the box's edge keep the tip", () => {
    // 50 characters: 400px laid out in a 400px box.
    const flush = sized(400);
    render(box());
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(
      "Mensagem para #geral · use @ para chamar um agente",
    );
    flush();
  });
});
