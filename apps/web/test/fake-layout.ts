/**
 * happy-dom has no layout: each message in a conversation's list (`.channel__messages`) stands 40 px under the one
 * before it, the list scrolled by its scrollTop; a short thread's under its panel's spacer. With a `listHeight`, the
 * list's own box spans that much from the top. Returns the way back.
 */
export function layOutRows(listHeight?: number) {
  const proto = HTMLElement.prototype as { getBoundingClientRect(): DOMRect };
  const own = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function (this: HTMLElement) {
    if (listHeight !== undefined && this.classList.contains("channel__messages"))
      return { top: 0, bottom: listHeight, height: listHeight, left: 0, right: 800, width: 800 } as DOMRect;
    const list = this.closest<HTMLElement>(".channel__messages");
    if (!list || !this.classList.contains("ac-msg")) return own.call(this);
    const spacer = list.closest(".thread-panel") ? 300 : 0;
    const top = spacer + [...list.querySelectorAll(".ac-msg")].indexOf(this) * 40 - list.scrollTop;
    return { top, bottom: top + 40, height: 40, left: 0, right: 800, width: 800 } as DOMRect;
  };
  return () => {
    delete (proto as Partial<typeof proto>).getBoundingClientRect;
  };
}

/**
 * `layOutRows`, and the conversation's list `height` px tall, its rows (40 px each) making its scroll height: a
 * conversation opening at its end draws only its last rows where it can read a size (`revealAbove`).
 */
export function layOutList(height: number) {
  const rows = layOutRows(height);
  const proto = HTMLElement.prototype as { clientHeight: number; scrollHeight: number };
  const isList = (el: HTMLElement) => el.classList.contains("channel__messages");
  Object.defineProperty(proto, "clientHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return isList(this) ? height : 0;
    },
  });
  Object.defineProperty(proto, "scrollHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return isList(this) ? Math.max(height, this.querySelectorAll(".ac-msg").length * 40) : 0;
    },
  });
  return () => {
    rows();
    delete (proto as Partial<typeof proto>).clientHeight;
    delete (proto as Partial<typeof proto>).scrollHeight;
  };
}
