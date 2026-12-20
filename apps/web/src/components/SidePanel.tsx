import { cx } from "@agenteschat/ui";
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useModalSheet } from "@/hooks/useModalSheet";
import { endLanding, leaveAnimated, takeOverLeaving } from "@/lib/leave";

/** How long rows arriving in a pane that just opened still rise in turn (a thread's replies loading after it lands). */
const LANDING_MS = 1200;

/**
 * Every side pane (a thread, search's results, an agent's page, a task's conversation or steps, Auditoria's details, a
 * DM's side on a narrow window): a card floating 8px in from the window's right and bottom, its top on the sheet's,
 * over a scrim that dims the whole window, the sidebar included (`.thread-panel` in threads.css; the geometry guard's
 * `floating` rule). A click on the scrim closes it; everything behind is inert while it is open and the focus comes
 * back when it goes. Esc is the pane's own (`useEscClose`): a pane with steps inside (search, then a thread) goes back a
 * step first. It slides in from the right and out again; a pane replacing another in the same commit just swaps.
 * `className` sizes it (`thread-panel--wide`, `tm-panel`, `dm-side--float`). `inAddress`: the URL holds it open (a
 * thread's `?thread=`, an agent's `?agent=`), so a history Back closes it by moving the URL (`useBackCloses`).
 * `container`: what it floats over when that is not the window, a dialog it opens from (a file over the viewer): it
 * hangs inside it, which keeps it in the dialog's focus and clicks, and its scrim dims only the dialog.
 */
export function SidePanel({
  label,
  onClose,
  className,
  panelRef,
  inAddress,
  container,
  children,
}: {
  label: string;
  onClose: () => void;
  className?: string;
  panelRef?: RefObject<HTMLElement | null>;
  inAddress?: boolean;
  container?: Element | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const own = useRef<HTMLElement>(null);
  const ref = panelRef ?? own;
  const scrim = useRef<HTMLButtonElement>(null);
  useModalSheet(ref, ".thread-panel__scrim");
  useLayoutEffect(() => {
    const panel = ref.current;
    const dim = scrim.current;
    if (takeOverLeaving([panel, dim])) for (const el of [panel, dim]) el?.setAttribute("data-swap", "");
    return () => leaveAnimated([dim, panel]);
  }, [ref]);
  // Landing: what is inside rises in turn (threads.css), replies that load meanwhile too; after it, rows just appear.
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || panel.hasAttribute("data-swap")) return;
    panel.setAttribute("data-landing", "");
    let stop = () => {};
    const timer = setTimeout(() => {
      stop = endLanding(panel);
    }, LANDING_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [ref]);
  // In <body>: `fixed` is the window's whatever the page does (a page's entrance holds a transform that would keep the
  // scrim off the sidebar), and everything else, #root, goes inert under it.
  return createPortal(
    <>
      <button
        ref={scrim}
        type="button"
        className="thread-panel__scrim"
        tabIndex={-1}
        aria-label={t("common.close")}
        onClick={onClose}
      />
      <aside
        ref={ref}
        tabIndex={-1}
        className={cx("thread-panel", className)}
        aria-label={label}
        data-in-address={inAddress ? "" : undefined}
      >
        {children}
      </aside>
    </>,
    container ?? document.body,
  );
}
