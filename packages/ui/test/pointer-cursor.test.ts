import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

const kit = () => Bun.file(new URL("../src/styles/components.css", import.meta.url).pathname).text();

/** The cursor each element with an id gets under the kit's stylesheet and `own` (a part's own rules, after it). */
async function cursors(html: string, own = "") {
  const sheet = document.createElement("style");
  sheet.textContent = `${await kit()}\n${own}`;
  document.head.append(sheet);
  document.body.innerHTML = html;
  return Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>("[id]")].map((el) => [el.id, getComputedStyle(el).cursor]),
  );
}

describe("the hand over what a click acts on", () => {
  test("a button, a summary, a checkbox and its label, and a control by its role show it, with no class of their own", async () => {
    expect(
      await cursors(`
        <button id="button" type="button">Salvar</button>
        <details><summary id="summary">Mais</summary></details>
        <label id="label"><input id="check" type="checkbox"> Lembrar</label>
        <input id="radio" type="radio">
        <div id="role-button" role="button" tabindex="0">Abrir</div>
        <div id="tab" role="tab">Arquivos</div>
        <div id="item" role="menuitemcheckbox">Fixar</div>
        <div id="option" role="option">Ada</div>
        <div id="switch" role="switch">Ligado</div>`),
    ).toEqual({
      button: "pointer",
      summary: "pointer",
      label: "pointer",
      check: "pointer",
      radio: "pointer",
      "role-button": "pointer",
      tab: "pointer",
      item: "pointer",
      option: "pointer",
      switch: "pointer",
    });
  });

  test("off, it says so; text, a field and its label keep their own", async () => {
    const got = await cursors(`
      <button id="off" type="button" disabled>Salvar</button>
      <div id="role-off" role="button" aria-disabled="true">Abrir</div>
      <label id="label-off"><input type="checkbox" disabled> Lembrar</label>
      <label id="field-label" for="name">Nome</label><input id="name">
      <p id="text">Texto</p>`);
    expect([got.off, got["role-off"], got["label-off"]]).toEqual(["not-allowed", "not-allowed", "not-allowed"]);
    for (const id of ["field-label", "name", "text"]) expect(got[id]).not.toBe("pointer");
  });

  test("a part's own cursor wins, by a single class", async () => {
    expect(
      await cursors(
        '<button id="scrim" class="scrim" type="button"></button><div id="handle" class="handle" role="button"></div>',
        ".scrim { cursor: default; } .handle { cursor: grab; }",
      ),
    ).toEqual({ scrim: "default", handle: "grab" });
  });
});
