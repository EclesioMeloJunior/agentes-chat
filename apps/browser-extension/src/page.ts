import type { BrowserCommand, BrowserRisk } from "@agenteschat/adapters/browser-device";

import { pageCursor } from "./cursor";
import { controlRisk } from "./risk";

type OnTab = Extract<BrowserCommand, { tab: string }>;
export type PageTask = {
  origin: string;
  handle: string;
} & (
  | { kind: "show"; name: string; takeOver: string; face: number[]; color: string }
  | { kind: "hide" | "check" | "dismiss" }
  | { kind: "inspect"; command: OnTab }
  | { kind: "act"; command: OnTab; reviewed?: BrowserRisk; link?: string }
);
type PageResult =
  | { ok: true; text: string; link?: string; risk?: BrowserRisk; glide?: number }
  | { ok: false; text: string };
type Entry = { element: HTMLElement; fingerprint: string; submitter?: HTMLElement; review?: string };
type PageState = {
  handle: string;
  chip: HTMLElement;
  refs: Map<string, Entry>;
  cursor: ReturnType<typeof pageCursor>;
  dispose: () => void;
};

/**
 * Runs only in the top frame’s isolated world. There is no page-to-worker bridge or script from the agent.
 * References point to actual nodes in this document, never a CSS selector.
 */
export function onPage(task: PageTask): PageResult {
  const world = globalThis as typeof globalThis & { agentesTab?: PageState };
  const success = (text: string): PageResult => ({ ok: true, text });
  const reject = (text: string): PageResult => ({ ok: false, text });
  const stale = () => reject("The tab or control changed. Ask for a fresh read.");
  if (window !== window.top || location.origin !== task.origin || !/^https?:$/.test(location.protocol)) return stale();
  const state = world.agentesTab;
  if (task.kind === "show") {
    state?.dispose();
    const chip = document.createElement("div");
    chip.style.cssText =
      "all:initial!important; position:fixed!important; bottom:16px!important; right:16px!important; z-index:2147483647!important; display:block!important; color-scheme:light dark!important";
    const shadow = chip.attachShadow({ mode: "closed" });
    const button = document.createElement("button");
    button.type = "button";
    button.style.cssText =
      "display:flex;gap:8px;align-items:center;max-width:85vw;overflow-wrap:anywhere;flex-wrap:wrap;border:1px solid color-mix(in srgb,CanvasText 14%,transparent);border-radius:14px 14px 14px 4px;background:Canvas;color:CanvasText;padding:8px 12px;box-shadow:0 6px 22px #0002,0 1px 3px #0001;font:500 13px/20px system-ui;cursor:pointer";
    const face = document.createElement("canvas");
    face.width = face.height = 48;
    face.style.cssText = "width:24px;height:24px";
    if (task.face.length)
      face.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(task.face), 48, 48), 0, 0);
    const name = document.createElement("bdi");
    name.textContent = task.name.slice(0, 32);
    name.style.opacity = "0.75";
    const take = document.createElement("strong");
    take.textContent = task.takeOver;
    button.append(face, name, take);
    const cursor = pageCursor(shadow, task.name, face, task.color);
    const dispose = () => {
      if (world.agentesTab?.chip === chip) delete world.agentesTab;
      window.removeEventListener("pagehide", dispose);
      cursor.clear();
      chip.remove();
    };
    button.addEventListener("click", (event) => {
      if (!event.isTrusted || world.agentesTab?.handle !== task.handle) return;
      dispose();
      void chrome.runtime.sendMessage({ type: "takeOver", handle: task.handle }).catch(() => {});
    });
    shadow.append(button);
    document.documentElement.append(chip);
    world.agentesTab = { handle: task.handle, chip, refs: new Map(), cursor, dispose };
    // A document restored from the back/forward cache must not retain its previous indicator or controls.
    window.addEventListener("pagehide", dispose, { once: true });
    return success(document.title.slice(0, 160));
  }
  if (!state || state.handle !== task.handle) return stale();
  if (task.kind === "hide") {
    state.dispose();
    return success("");
  }
  if (task.kind === "dismiss") {
    state.refs.clear();
    state.cursor.clear();
    return success("");
  }
  if (!state.chip.isConnected) return reject("The sharing indicator disappeared. Stop and share again.");
  if (task.kind === "check" || !("command" in task)) return success(document.title.slice(0, 160));
  const command = task.command;
  const controls =
    'a[href],button,input,select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="tab"],[role="option"]';
  const secret =
    'input[type="password"],input[type="file"],[autocomplete*="password" i],[autocomplete*="one-time-code" i],[autocomplete^="cc-" i],[autocomplete*=" cc-" i],[data-private],[data-sensitive],[contenteditable]:not([contenteditable="false"])';
  const clean = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "";
  // An implicit label may wrap a textarea or a private element. Use the same filter as the page text.
  function plainText(root: Element, limit: number) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let body = "";
    for (let node = walker.nextNode(), n = 0; node && n < 12000 && body.length < limit; node = walker.nextNode(), n++) {
      const parent = node.parentElement;
      if (!parent || parent.closest(`script,style,noscript,template,textarea,input,select,option,svg,${secret}`))
        continue;
      const text = node.textContent?.replace(/\s+/g, " ").trim();
      if (text && visible(parent)) body += `${text.slice(0, limit - body.length)}\n`;
    }
    return body.trim();
  }
  function label(el: HTMLElement) {
    const button = el instanceof HTMLInputElement && ["button", "submit"].includes(el.type);
    const labelledBy = el
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .slice(0, 4)
      .map((id) => {
        const text = document.getElementById(id);
        return text ? plainText(text, 120) : "";
      })
      .join(" ")
      .trim();
    const associated =
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
        ? el.labels?.[0]
        : undefined;
    const text = el.matches("input,textarea,select") ? "" : plainText(el, 120);

    return clean(
      labelledBy ||
        el.getAttribute("aria-label") ||
        (button && el.value) ||
        (associated && plainText(associated, 120)) ||
        text ||
        el.getAttribute("placeholder") ||
        el.title ||
        el.getAttribute("name") ||
        el.getAttribute("role") ||
        el.localName,
    );
  }
  function visible(el: HTMLElement) {
    if (!el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    return rendered(el);
  }
  // aria-hidden and inert do not keep a field out of a screenshot.
  function rendered(el: HTMLElement) {
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const style = getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility === "visible" &&
      Number(style.opacity) !== 0 &&
      el.getClientRects().length > 0
    );
  }
  function sensitive(el: HTMLElement) {
    if (el.closest(secret) || el.querySelector(secret)) return true;
    const id = [
      el.id,
      el.getAttribute("name"),
      el.getAttribute("autocomplete"),
      el.getAttribute("placeholder"),
      el.getAttribute("aria-label"),
      label(el),
    ]
      .join(" ")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return /password|passcode|passwd|senha|captcha|one.?time|otp\b|\bpin\b|security.?code|verification.?code|codigo de (acesso|seguranca|verificacao)|card.?number|credit.?card|cartao|cvv|cvc|cc-number|cc-exp|cc-csc|authenticat|private.?key|api.?key|access.?token|recovery.?code|codigo de recuperacao|secret.?key|chave privada|seed.?phrase/i.test(
      id,
    );
  }
  const formFor = (el: HTMLElement) =>
    "form" in el && el.form instanceof HTMLFormElement ? el.form : el.closest("form");
  // Include fields associated by the form attribute even when they sit outside the form's subtree.
  const privateForms = new Map<HTMLFormElement, boolean>();
  function privateForm(form: HTMLFormElement) {
    if (command.action === "read" && privateForms.has(form)) return privateForms.get(form);
    const blocked =
      !!form.querySelector(secret) ||
      Array.from(form.elements).some(
        (field) =>
          field instanceof HTMLElement &&
          (field.matches(secret) || (field.matches('input:not([type="hidden"]),textarea,select') && sensitive(field))),
      );
    if (command.action === "read") privateForms.set(form, blocked);
    return blocked;
  }
  function usable(el: HTMLElement) {
    if (!visible(el) || el.matches(':disabled,[aria-disabled="true"],input[type="hidden"]') || sensitive(el))
      return false;
    const form = formFor(el);
    if (form && privateForm(form)) return false;
    if (el instanceof HTMLAnchorElement && (!/^https?:$/.test(el.protocol) || el.username || el.password)) return false;
    return !(
      el instanceof HTMLInputElement &&
      ![
        "text",
        "search",
        "email",
        "url",
        "tel",
        "number",
        "button",
        "submit",
        "checkbox",
        "radio",
        "date",
        "time",
      ].includes(el.type)
    );
  }
  function defaultSubmitter(el: HTMLElement) {
    if (!(el instanceof HTMLInputElement) || !el.form || ["button", "checkbox", "radio", "submit"].includes(el.type))
      return;
    return Array.from(el.form.elements).find(
      (field): field is HTMLInputElement | HTMLButtonElement =>
        (field instanceof HTMLButtonElement || field instanceof HTMLInputElement) && field.type === "submit",
    );
  }
  function trigger(el: HTMLElement) {
    return command.action === "press" && command.key === "Enter" ? (defaultSubmitter(el) ?? el) : el;
  }
  function linkFor(el: HTMLElement) {
    if (
      command.action !== "click" &&
      !(command.action === "press" && (command.key === "Enter" || command.key === "Space"))
    )
      return;
    const anchor = el.closest<HTMLAnchorElement>("a[href]");
    if (anchor) return anchor.href;
    const form = formFor(el);
    if (form && (el instanceof HTMLButtonElement || el instanceof HTMLInputElement)) {
      if (el.type === "submit") return el.hasAttribute("formaction") ? el.formAction : form.action;
      if (command.action === "press" && command.key === "Enter" && el instanceof HTMLInputElement) {
        const submit = defaultSubmitter(el);
        return submit?.hasAttribute("formaction") ? submit.formAction : form.action;
      }
    }
  }
  function riskFor(el: HTMLElement) {
    if (!("ref" in command)) return;
    const control = trigger(el);
    const form = formFor(control);
    const dialog = control.closest('dialog,[role="dialog"],[role="alertdialog"]');
    const target = linkFor(el);
    const path = target && URL.canParse(target) ? new URL(target).pathname : "";
    const heading = (dialog ?? form)?.querySelector('h1,h2,h3,legend,[role="heading"]');
    const context = [
      path,
      form?.id,
      form?.getAttribute("name"),
      dialog?.getAttribute("aria-label"),
      dialog && plainText(dialog, 280),
      heading && plainText(heading, 220),
    ].join(" ");
    const identity = [
      control.id,
      control.getAttribute("name"),
      control.title,
      control.getAttribute("aria-label"),
      control instanceof HTMLInputElement && ["button", "submit"].includes(control.type)
        ? control.value
        : plainText(control, 160),
    ].join(" ");
    return controlRisk(command, label(control), identity, context);
  }
  // A one-time decision applies to the form the person saw. This snapshot stays in the isolated document.
  function reviewSnapshot(el: HTMLElement) {
    const form = formFor(el);
    const dialog = el.closest('dialog,[role="dialog"],[role="alertdialog"]');
    const inputs =
      form &&
      Array.from(form.elements).flatMap((field) => {
        if (
          !(
            field instanceof HTMLInputElement ||
            field instanceof HTMLSelectElement ||
            field instanceof HTMLTextAreaElement
          ) ||
          field.matches(':disabled,[type="hidden"]') ||
          sensitive(field)
        )
          return [];
        return [[field.name, field.value, field instanceof HTMLInputElement && field.checked]];
      });
    return JSON.stringify([dialog && plainText(dialog, 500), form && plainText(form, 500), inputs]);
  }
  function fingerprint(el: HTMLElement) {
    const form = formFor(el);
    const submit = defaultSubmitter(el);
    return JSON.stringify([
      location.href,
      el.localName,
      el.id,
      el.getAttribute("name"),
      el.getAttribute("role"),
      el.getAttribute("type"),
      el.title,
      submit && [label(submit), submit.formAction, submit.formMethod, submit.disabled, submit.id, submit.value],
      label(el),
      el instanceof HTMLInputElement && ["button", "submit"].includes(el.type) ? el.value : null,
      el.closest<HTMLAnchorElement>("a[href]")?.href,
      el instanceof HTMLButtonElement || el instanceof HTMLInputElement ? el.formAction : null,
      form?.action,
      form?.method,
      el instanceof HTMLSelectElement
        ? Array.from(el.options)
            .slice(0, 30)
            .map((o) => [o.label, o.value, o.disabled])
        : null,
    ]);
  }
  if (command.action === "screenshot") {
    state.cursor.clear();
    const blocked = Array.from(
      document.querySelectorAll<HTMLElement>(`${secret},iframe,frame,fencedframe,object,embed,input,textarea,select`),
    ).some((el) => rendered(el) && (!el.matches("input,textarea,select") || sensitive(el)));
    return blocked ? reject("This page has private or embedded fields. Ask the person to take over.") : success("");
  }
  if (command.action === "read") {
    state.cursor.point(null, "read", false);
    state.refs.clear();
    const prefix = crypto.getRandomValues(new Uint32Array(1))[0]?.toString(16);
    const out: { ref: string; kind: string; label: string; options?: string[] }[] = [];
    let visited = 0;
    for (const el of document.querySelectorAll<HTMLElement>(controls)) {
      if (out.length >= 100 || ++visited > 3000) break;
      if (!usable(el)) continue;
      const ref = `r${prefix}_${out.length + 1}`;
      state.refs.set(ref, { element: el, fingerprint: fingerprint(el), submitter: defaultSubmitter(el) });
      const kind = el.getAttribute("role") || (el instanceof HTMLInputElement ? el.type : el.localName);
      out.push({
        ref,
        kind: clean(kind),
        label: label(el),
        ...(el instanceof HTMLSelectElement
          ? {
              options: Array.from(el.options)
                .slice(0, 30)
                .map((o) => clean(o.label)),
            }
          : {}),
      });
    }
    const page = { site: location.origin, title: document.title.slice(0, 160), controls: out, text: "" };
    while (out.length && JSON.stringify(page).length > 14500) {
      const dropped = out.pop();
      if (dropped) state.refs.delete(dropped.ref);
    }
    // Count escaped characters too. Cutting the serialized reply could leave the agent with invalid JSON.
    page.text = plainText(document.body ?? document.documentElement, 13500);
    while (page.text && JSON.stringify(page).length > 23500)
      page.text = page.text.slice(0, Math.floor(page.text.length * 0.85));
    return success(JSON.stringify(page));
  }
  if (command.action === "scroll") {
    state.cursor.point(null, command.pixels < 0 ? "up" : "down", false);
    window.scrollBy({ top: command.pixels, behavior: "instant" });
    return success(`Scrolled to ${window.scrollY}.`);
  }
  if (!("ref" in command)) return success("");
  const entry = state.refs.get(command.ref);
  if (!entry) return stale();
  const el = entry.element;
  const original = () => {
    const control = trigger(el);
    return (
      usable(el) &&
      fingerprint(el) === entry.fingerprint &&
      (control === el || (control === entry.submitter && usable(control)))
    );
  };
  if (!original()) return stale();
  const gesture = command.action === "fill" || command.action === "press" ? "type" : "click";
  if (task.kind === "inspect") {
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    if (!original()) return stale();
    const risk = riskFor(el);
    const link = linkFor(el);
    if (risk || command.risk || (link && !link.startsWith(`${location.origin}/`))) entry.review = reviewSnapshot(el);
    const glide = state.cursor.point(el, gesture, true);
    return { ok: true, text: label(trigger(el)), link, risk, glide };
  }
  const unchanged = () =>
    original() &&
    riskFor(el) === task.reviewed &&
    linkFor(el) === task.link &&
    (!entry.review || reviewSnapshot(el) === entry.review);
  state.refs.clear();
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  if (!unchanged()) return stale();
  state.cursor.point(el, gesture, false);
  if (command.action === "click") {
    el.click();
    return success("Clicked.");
  }
  el.focus({ preventScroll: true });
  if (document.activeElement !== el || !unchanged()) return stale();
  if (command.action === "fill") {
    if (
      !(
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement &&
          ["text", "search", "email", "url", "tel", "number", "date", "time"].includes(el.type))
      ) ||
      el.readOnly
    )
      return reject("Not an editable text field.");
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, command.text);
    if (el.value !== command.text) return reject("The field rejected this value.");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: command.text }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return success("Filled.");
  }
  if (command.action === "select") {
    if (!(el instanceof HTMLSelectElement)) return reject("Not a select control.");
    const choice = Array.from(el.options)
      .slice(0, 30)
      .find((o) => !o.matches(":disabled") && clean(o.label) === command.text);
    if (!choice) return reject("No matching option.");
    el.selectedIndex = choice.index;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return success("Selected.");
  }
  if (command.action !== "press") return stale();
  const key = command.key === "Space" ? " " : command.key;
  const fire = (type: string) =>
    el.dispatchEvent(new KeyboardEvent(type, { key, code: command.key, bubbles: true, cancelable: true }));
  if (fire("keydown") && unchanged()) {
    if (
      (key === "Enter" || key === " ") &&
      el.matches(
        'a,button,summary,[role="button"],input[type="checkbox"],input[type="radio"],input[type="button"],input[type="submit"]',
      )
    )
      el.click();
    else if (key === "Enter" && el instanceof HTMLInputElement) el.form?.requestSubmit(defaultSubmitter(el));
    else if (key === "Tab") {
      const items = Array.from(document.querySelectorAll<HTMLElement>(controls)).filter(usable);
      items[items.indexOf(el) + 1]?.focus();
    }
  }
  fire("keyup");
  return success("Key sent.");
}
