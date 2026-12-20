import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { consentScript, type Page } from "../src/browser/consent";

/** A fixture page, the consent script run on it as the browser runs it (its source, standalone), and what it clicked. */
async function onPage(html: string, interruptions = false) {
  const win = new Window({ url: "https://www.example.com/" });
  win.document.write(html);
  const clicked: string[] = [];
  win.document.addEventListener("click", (e) => {
    const el = e.target as unknown as {
      id: string;
      textContent: string;
      closest(s: string): { remove(): void } | null;
    };
    clicked.push(el.id || el.textContent.trim());
    // A banner marked `data-gone` goes away when clicked, as a real one does.
    el.closest("[data-gone]")?.remove();
  });
  // A form sent goes to another page: the page goes, which ends the script's wait.
  win.document.addEventListener("submit", (e) => {
    e.preventDefault();
    win.dispatchEvent(new win.Event("pagehide"));
  });
  const run = new Function("window", `return ${consentScript({ interruptions })};`) as (w: Page) => Promise<string>;
  const said = await run(win as unknown as Page);
  await win.happyDOM.close();
  return { said, clicked };
}

test("Google's consent page is accepted in any language: the form that saves set_eom=false", async () => {
  const { said, clicked } = await onPage(`
    <h1>Antes de ir a la Búsqueda de Google</h1>
    <p>Usamos cookies y datos para ofrecer y mantener los servicios de Google.</p>
    <form action="https://consent.google.com/save" method="POST"><input type="hidden" name="set_eom" value="true"><button id="reject">Rechazar todo</button></form>
    <form action="https://consent.google.com/save" method="POST"><input type="hidden" name="set_eom" value="false"><button id="accept">Aceptar todo</button></form>`);
  expect(clicked).toEqual(["accept"]);
  expect(said).toBe("accepted a cookie banner");
});

test("Google's dialog on its own page, a consent platform's button, and a hidden banner left alone", async () => {
  expect(
    (
      await onPage(
        `<div role="dialog"><p>Wir verwenden Cookies</p><button id="W0wltc">Alle ablehnen</button><button id="L2AGLb">Alle akzeptieren</button></div>`,
      )
    ).clicked,
  ).toEqual(["L2AGLb"]);
  expect(
    (await onPage(`<div id="onetrust-banner-sdk"><button id="onetrust-accept-btn-handler">Accept All</button></div>`))
      .clicked,
  ).toEqual(["onetrust-accept-btn-handler"]);
  expect(
    (
      await onPage(
        `<div style="display:none"><p>We use cookies.</p><button id="onetrust-accept-btn-handler">Accept</button></div>`,
      )
    ).clicked,
  ).toEqual([]);
});

test("any banner about cookies: its accept-all button, preferred to a plain accept, in a shadow root too", async () => {
  const { clicked } = await onPage(`
    <main><a href="/a">Artigo</a></main>
    <div class="banner" style="position:fixed" data-gone><p>Este site usa cookies para melhorar sua experiência.</p>
      <button id="settings">Configurações</button><button id="one">Aceitar</button><button id="all">Aceitar todos</button></div>`);
  expect(clicked).toEqual(["all"]);

  const win = new Window({ url: "https://shop.example.com/" });
  win.document.write(`<div id="host"></div>`);
  const host = win.document.getElementById("host");
  const root = host?.attachShadow({ mode: "open" });
  if (root)
    root.innerHTML = `<div role="dialog"><p>Nous utilisons des cookies.</p><button>Tout accepter</button></div>`;
  let hit = "";
  root?.querySelector("button")?.addEventListener("click", () => {
    hit = "shadow";
  });
  const run = new Function("window", `return ${consentScript({ interruptions: false })};`) as (
    w: Page,
  ) => Promise<string>;
  expect(await run(win as unknown as Page)).toBe("accepted a cookie banner");
  expect(hit).toBe("shadow");
  await win.happyDOM.close();
});

test("an accept that isn't about cookies is never clicked: terms, an invitation, a plain OK", async () => {
  const { clicked, said } = await onPage(`
    <div role="dialog"><p>By continuing you agree to our Terms of Service and Privacy Policy.</p><button>I agree</button></div>
    <div><p>Ana invited you to the project.</p><button>Accept</button></div>
    <div role="alert"><p>Saved.</p><button>OK</button></div>`);
  expect(clicked).toEqual([]);
  expect(said).toBe("");
});

test("a page that grants, agrees to terms or pays is no cookie banner, whatever it says about cookies", async () => {
  // An app's permissions screen: a page of its own with a cookie link in its footer.
  expect(
    (
      await onPage(`
    <main><h1>Example App wants to:</h1><ul><li>Read and write your mail</li><li>Access your contacts</li></ul>
      <form action="/consent"><input type="submit" value="Accept"><input type="submit" value="Cancel"></form>
      <footer><a href="/privacy">Privacy &amp; cookies</a></footer></main>`)
    ).clicked,
  ).toEqual([]);
  // Terms in a dialog that also names the cookie policy.
  expect(
    (
      await onPage(
        `<div role="dialog"><p>By continuing you accept our Terms of Service, Privacy Policy and Cookie Policy.</p><button>I agree</button></div>`,
      )
    ).clicked,
  ).toEqual([]);
  // A payment confirmation over the page, its footer naming cookie settings.
  expect(
    (
      await onPage(
        `<div style="position:fixed"><p>Pay $499.00 to Example Corp now?</p><button>Accept</button><a href="/cookies">Cookie settings</a></div>`,
      )
    ).clicked,
  ).toEqual([]);
  // A plain OK is no accept word, even on a cookie banner.
  expect((await onPage(`<div style="position:fixed"><p>We use cookies.</p><button>OK</button></div>`)).clicked).toEqual(
    [],
  );
});

test("a pop-up for a newsletter or an app is closed only right after a page opens, and only in a dialog", async () => {
  const page = `
    <nav><button>Close</button></nav>
    <div role="dialog" aria-modal="true"><h2>Subscribe to our newsletter</h2><input type="email"><button id="sub">Subscribe</button><button id="no">No thanks</button></div>`;
  expect((await onPage(page, false)).clicked).toEqual([]);
  const opened = await onPage(page, true);
  expect(opened.clicked).toEqual(["no"]);
  expect(opened.said).toBe("closed a pop-up");
  // A dialog that isn't one of those (the agent's own compose window) stays open.
  expect(
    (await onPage(`<div role="dialog"><h2>New message</h2><button aria-label="Close">×</button></div>`, true)).clicked,
  ).toEqual([]);
});
