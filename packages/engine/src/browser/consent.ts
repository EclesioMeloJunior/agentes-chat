/**
 * Cookie and consent walls, and the pop-ups that cover a page as it opens, handled in the agent's browser by code,
 * never left to the model: run in the page after every action that waits for it (`browser/surface.ts`) and on every
 * page `web_search` reads there. Cookies are accepted (product decision: agents accept them, as a person in a hurry
 * does). Google's and YouTube's own consent (`consent.google.*`, the dialog on google.com) in every language, the
 * common consent platforms, then any button whose whole label is an "accept" word inside a banner over the page (fixed or a dialog) about
 * cookies. A pop-up asking for a newsletter, notifications or an app is closed only right after a page opens
 * (`interruptions`): later, a dialog may be one the agent opened itself.
 *
 * It runs as the page's own script (`agent-browser eval`), so it reads no global but `win`: `consentScript` sends
 * its source. Answers what it did in fixed words, never the page's (`accepted a cookie banner`), or "".
 */
export async function clearConsent(win: Page, options: { interruptions: boolean }): Promise<string> {
  const doc = win.document;
  const norm = (s: string) =>
    s
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
      .replace(/^[\s"'“”«»✓✔]+|[\s"'“”«»!.✓✔]+$/g, "");
  const ACCEPT = new Set(
    [
      // English
      "accept",
      "accept all",
      "accept all cookies",
      "accept cookies",
      "accept and close",
      "accept & close",
      "accept and continue",
      "accept & continue",
      "allow all",
      "allow all cookies",
      "allow cookies",
      "agree",
      "i agree",
      "agree and close",
      "agree & close",
      "agree and continue",
      "i accept",
      "got it",
      "i understand",
      "understood",
      "yes, i agree",
      // Spanish
      "aceptar",
      "aceptar todo",
      "aceptar todas",
      "aceptar todos",
      "aceptar todas las cookies",
      "aceptar cookies",
      "aceptar y cerrar",
      "aceptar y continuar",
      "acepto",
      "permitir todas",
      "permitir todo",
      "de acuerdo",
      "estoy de acuerdo",
      "entendido",
      "consentir",
      // Portuguese
      "aceitar",
      "aceitar tudo",
      "aceitar todos",
      "aceitar todos os cookies",
      "aceitar cookies",
      "aceitar e fechar",
      "aceitar e continuar",
      "aceito",
      "concordo",
      "permitir todos",
      "entendi",
      // French
      "accepter",
      "tout accepter",
      "accepter tout",
      "accepter et fermer",
      "accepter & fermer",
      "accepter et continuer",
      "accepter les cookies",
      "j'accepte",
      "autoriser tous",
      "tout autoriser",
      "d'accord",
      "j'ai compris",
      // German
      "akzeptieren",
      "alle akzeptieren",
      "alle cookies akzeptieren",
      "akzeptieren und schließen",
      "akzeptieren & schließen",
      "akzeptieren und weiter",
      "alle annehmen",
      "annehmen",
      "zustimmen",
      "alle zulassen",
      "ich stimme zu",
      "einverstanden",
      "verstanden",
      // Italian
      "accetta",
      "accetta tutto",
      "accetta tutti",
      "accetta e chiudi",
      "accetta e continua",
      "accetto",
      "consenti tutti",
      "ho capito",
      // Dutch, Nordic, Central and Eastern Europe
      "accepteren",
      "alles accepteren",
      "alle cookies accepteren",
      "alles toestaan",
      "akkoord",
      "ik ga akkoord",
      "acceptera alla",
      "godkänn alla",
      "accepter alle",
      "tillad alle",
      "godta alle",
      "aksepter alle",
      "hyväksy kaikki",
      "zaakceptuj wszystko",
      "akceptuj wszystkie",
      "akceptuję",
      "zgadzam się",
      "přijmout vše",
      "souhlasím",
      "acceptă tot",
      "accept toate",
      "összes elfogadása",
      "elfogadom",
      "αποδοχή όλων",
      "αποδοχή",
      "принять все",
      "принять",
      "согласен",
      "прийняти все",
      "tümünü kabul et",
      "kabul et",
      "kabul ediyorum",
      // Asia, Middle East
      "すべて受け入れる",
      "すべて同意する",
      "同意する",
      "同意",
      "全部接受",
      "接受全部",
      "全部同意",
      "接受",
      "我同意",
      "모두 수락",
      "모두 동의",
      "수락",
      "동의",
      "동의합니다",
      "terima semua",
      "setuju",
      "chấp nhận tất cả",
      "đồng ý",
      "ยอมรับทั้งหมด",
      "ยอมรับ",
      "सभी स्वीकार करें",
      "स्वीकार करें",
      "قبول الكل",
      "موافق",
      "אישור הכל",
      "אני מסכים",
    ].map(norm),
  );
  const ALL =
    /all|tout|todo|todas|todos|tudo|tutt|wszystk|vše|toate|összes|kaikki|semua|όλων|все|tümünü|すべて|全部|모두|tất cả|ทั้งหมด|सभी|الكل|הכל/i;
  const COOKIES = /cookie|kuki|쿠키|クッキー|куки|кукі|คุกกี้|कुकी|עוגיות|تعريف الارتباط/i;
  const DISMISS = new Set(
    [
      "close",
      "×",
      "✕",
      "x",
      "dismiss",
      "no thanks",
      "no, thanks",
      "not now",
      "maybe later",
      "later",
      "skip",
      "continue in browser",
      "continue on web",
      "stay on web",
      "continue to website",
      "cerrar",
      "no, gracias",
      "no gracias",
      "ahora no",
      "más tarde",
      "omitir",
      "continuar en el navegador",
      "fechar",
      "não, obrigado",
      "não obrigado",
      "agora não",
      "mais tarde",
      "pular",
      "continuar no navegador",
      "fermer",
      "non merci",
      "pas maintenant",
      "plus tard",
      "continuer dans le navigateur",
      "schließen",
      "nein danke",
      "nicht jetzt",
      "jetzt nicht",
      "später",
      "chiudi",
      "no grazie",
      "non ora",
      "閉じる",
      "後で",
      "关闭",
      "關閉",
      "以后再说",
      "닫기",
      "나중에",
    ].map(norm),
  );
  const INTERRUPTION =
    /newsletter|subscribe|sign up for|notification|get the app|download (the|our) app|open in (the )?app|install|app store|google play|suscr[ií]b|notificaci|aplicaci[oó]n|descarga la app|inscreva|assine|notifica[çc]|aplicativo|baixe o app|abonn|t[ée]l[ée]charge|benachrichtigung|herunterladen|iscriviti|scarica/i;

  /** Everything clickable on the page, open shadow roots included (consent platforms draw there). */
  const clickables = () => {
    const out: PageElement[] = [];
    const walk = (root: PageRoot) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.matches("button, a, [role=button], input[type=submit], input[type=button]")) out.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(doc);
    return out;
  };
  const parentOf = (el: PageElement): PageElement | null => el.parentElement ?? el.getRootNode().host ?? null;
  const shown = (el: PageElement) => {
    for (let e: PageElement | null = el; e; e = parentOf(e)) {
      if (e.hasAttribute("hidden") || e.getAttribute("aria-hidden") === "true") return false;
      const s = win.getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden") return false;
    }
    return true;
  };
  const label = (el: PageElement) => {
    const text = el.tagName === "INPUT" ? (el.value ?? "") : (el.innerText ?? el.textContent ?? "");
    return norm(text || el.getAttribute("aria-label") || el.getAttribute("title") || "");
  };
  /**
   * The text of the nearest block over the page (fixed, sticky or a dialog) around `el`, at most 10 levels up and
   * `max` characters, that `about` matches; or null. A banner sits over the page: a page of its own that merely
   * links to its cookie policy (an app's permissions screen, a checkout) is no banner.
   */
  const within = (el: PageElement, about: RegExp, max: number) => {
    let e: PageElement | null = parentOf(el);
    for (let depth = 0; e && depth < 10; depth++, e = parentOf(e)) {
      const text = e.textContent ?? "";
      if (text.length > max || e.tagName === "BODY" || e.tagName === "HTML") return null;
      const over =
        e.matches("[role=dialog], [role=alertdialog], [aria-modal=true], dialog") ||
        ["fixed", "sticky"].includes(win.getComputedStyle(e).position);
      if (over && about.test(text)) return text;
    }
    return null;
  };
  /** A block that grants, agrees to terms or pays is never a cookie banner, whatever it says about cookies. */
  const GRANTS =
    /wants to|access to your|\bpermissions?\b|authori[sz]e|terms of (service|use)|t[ée]rminos de (servicio|uso)|termos de (uso|servi[çc]o)|conditions g[ée]n[ée]rales|nutzungsbedingungen|\bpay\b|\bpagar\b|payment|pagamento|paiement|zahlung|purchase|\bcompra|place (your )?order|subscription|suscripci[oó]n|assinatura|abonnement|install|download/i;

  /** Google's and YouTube's own consent: the page's or the dialog's "Accept all", whatever its language. */
  const google = (): PageElement | null => {
    for (const form of Array.from(doc.querySelectorAll('form[action*="consent."]'))) {
      const accept = form.querySelector('input[name="set_eom"]')?.value === "false";
      const button = form.querySelector("button, input[type=submit]");
      if (accept && /\/save\b/.test(form.getAttribute("action") ?? "") && button) return button;
    }
    return null;
  };
  const KNOWN = [
    "#L2AGLb",
    "#onetrust-accept-btn-handler",
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll",
    "#CybotCookiebotDialogBodyButtonAccept",
    "#didomi-notice-agree-button",
    ".fc-cta-consent",
    "[data-testid=uc-accept-all-button]",
    "#truste-consent-button",
    ".cky-btn-accept",
    ".iubenda-cs-accept-btn",
    ".cmplz-accept",
    "#cn-accept-cookie",
  ].join(",");

  // Each control is clicked once: one still there after its click didn't do what it says.
  const clicked = new Set<PageElement>();
  const fresh = (el: PageElement) => !clicked.has(el) && shown(el);
  const pick = (): { el: PageElement; what: string } | null => {
    const g = google();
    if (g && !clicked.has(g)) return { el: g, what: "accepted a cookie banner" };
    const known = Array.from(doc.querySelectorAll(KNOWN)).find(fresh);
    if (known) return { el: known, what: "accepted a cookie banner" };
    const all = clickables();
    const accepts = all
      .filter((el) => {
        if (!ACCEPT.has(label(el)) || !fresh(el)) return false;
        const block = within(el, COOKIES, 1500);
        return block !== null && !GRANTS.test(block);
      })
      .sort((a, b) => Number(ALL.test(label(b))) - Number(ALL.test(label(a))));
    if (accepts[0]) return { el: accepts[0], what: "accepted a cookie banner" };
    if (!options.interruptions) return null;
    const close = all.find((el) => DISMISS.has(label(el)) && fresh(el) && within(el, INTERRUPTION, 4000) !== null);
    return close ? { el: close, what: "closed a pop-up" } : null;
  };

  /** After a click: until the page goes (a form sent, a link) or its document has been quiet a moment. */
  const settle = (el: PageElement) =>
    new Promise<void>((resolve) => {
      const leaves =
        (!!el.form && (el.type === "submit" || el.tagName === "BUTTON")) ||
        (el.tagName === "A" && /^(https?:|\/)/.test(el.getAttribute("href") ?? ""));
      const watch = new win.MutationObserver(() => {
        if (leaves) return;
        win.clearTimeout(quiet);
        quiet = win.setTimeout(end, 200);
      });
      const end = () => {
        watch.disconnect();
        resolve();
      };
      win.addEventListener("pagehide", end, { once: true });
      let quiet = win.setTimeout(end, leaves ? 3000 : 300);
      watch.observe(doc, { subtree: true, childList: true, attributes: true });
      win.setTimeout(end, 3000);
    });

  const done: string[] = [];
  // ponytail: a consent form inside a cross-origin frame (some consent platforms) is out of the page's reach.
  // Within the eval's time (`surface.ts`): at most three clicks, none started after 4 s.
  const until = Date.now() + 4000;
  for (let round = 0; round < 3 && Date.now() < until; round++) {
    const hit = pick();
    if (!hit) break;
    if (!done.includes(hit.what)) done.push(hit.what);
    clicked.add(hit.el);
    hit.el.click();
    await settle(hit.el);
  }
  return done.join("; ");
}

/** What `clearConsent` uses of the page (the engine compiles without the DOM's types). */
interface PageElement {
  tagName: string;
  parentElement: PageElement | null;
  shadowRoot: PageRoot | null;
  textContent: string | null;
  innerText?: string;
  value?: string;
  type?: string;
  form?: unknown;
  matches(selector: string): boolean;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  getRootNode(): { host?: PageElement };
  querySelector(selector: string): PageElement | null;
  click(): void;
}
interface PageRoot {
  querySelectorAll(selector: string): ArrayLike<PageElement>;
}
export interface Page {
  document: PageRoot;
  getComputedStyle(el: PageElement): { display: string; visibility: string; position: string };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
  addEventListener(type: "pagehide", fn: () => void, options: { once: true }): void;
  MutationObserver: new (
    fn: () => void,
  ) => { observe(target: PageRoot, options: Record<string, boolean>): void; disconnect(): void };
}

/** The page script that runs `clearConsent` (`agent-browser eval`): its source, standalone. */
export const consentScript = (options: { interruptions: boolean }) =>
  `(${clearConsent.toString()})(window, ${JSON.stringify(options)})`;
