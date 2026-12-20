/** Leave time for the scroll view to take a drag, well before iOS asks for the menu. */
const PREPARE_MS = 100;
const SLOP = 8;

type Touch = { nativeEvent: { pageX: number; pageY: number; touches: readonly unknown[] } };

/** Observe the touch without taking the responder from the list, a link, or the native menu itself. */
export function menuHold(prepare: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let x = 0;
  let y = 0;
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    onTouchStart({ nativeEvent: e }: Touch) {
      cancel();
      if (e.touches.length !== 1) return;
      x = e.pageX;
      y = e.pageY;
      timer = setTimeout(() => {
        timer = undefined;
        prepare();
      }, PREPARE_MS);
    },
    onTouchMove({ nativeEvent: e }: Touch) {
      if (timer !== undefined && (e.touches.length !== 1 || Math.hypot(e.pageX - x, e.pageY - y) > SLOP)) cancel();
    },
    onTouchEnd: cancel,
    onTouchCancel: cancel,
  };
}

/** Wait for the native menu to relinquish presentation before pushing a screen or opening a picker. */
export function menuClose() {
  let pending: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    pending = undefined;
  };
  const closed = () => {
    const run = pending;
    cancel();
    run?.();
  };
  return {
    after(action: () => void) {
      cancel();
      pending = action;
      // UIKit can close without an animator, in which case there is no completion event.
      timer = setTimeout(closed, 700);
    },
    closed,
    cancel,
  };
}
