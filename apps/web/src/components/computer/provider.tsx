import { type Seat, screenId } from "@agenteschat/client/lib/seat";
import { SeatContext } from "@agenteschat/client/lib/seat-context";
import { type ReactNode, Suspense, useCallback, useMemo, useState } from "react";
import { useOrg } from "@/components/org-context";
import { useDirectory } from "@/hooks/useDirectory";
import { lazyDialog } from "@/lib/lazy-dialog";
import { markFrom, morph } from "./morph";
import { type OpenComputer, OpenComputerContext, type OpenComputerOptions, OpenedComputerContext } from "./open";

// The dialog (the agent's screen, its browser and desktop views) comes when a computer opens, not with the shell.
const LazyComputerDialog = lazyDialog(() => import("./ComputerDialog").then((m) => m.ComputerDialog));

/**
 * One computer dialog for the workspace: its agent page's entry, the DM's button, a computer's page and the
 * chat's cards open an agent's computer here, in place.
 */
export function ComputerDialogProvider({ children }: { children: ReactNode }) {
  const { org } = useOrg();
  const dir = useDirectory(org.id);
  const [opened, setOpened] = useState<{ agentId: string; seat?: Seat; start?: OpenComputerOptions } | null>(null);
  const agent = opened ? dir.agentById.get(opened.agentId) : undefined;
  const open = useCallback<OpenComputer>((agentId, seat, start) => {
    const show = () => setOpened({ agentId, ...(seat ? { seat } : {}), ...(start ? { start } : {}) });
    const from = start?.from;
    if (!from) return show();
    // Grown out of a card (ADR 0058 §19): the dialog's code first, so the movement's last picture is the dialog
    // itself and not the empty place a suspended one leaves. Without it, the dialog opens as it can.
    void LazyComputerDialog.load().then(
      () =>
        morph("grow", show, {
          before: () => markFrom(from, "frame"),
          after: () => markFrom(from, "behind"),
          done: () => markFrom(from, null),
        }),
      show,
    );
  }, []);
  const close = useCallback(() => setOpened(null), []);
  const seatOf = useMemo(
    () => (opened?.seat ? { agentId: opened.agentId, seat: opened.seat } : undefined),
    [opened?.agentId, opened?.seat],
  );
  return (
    <OpenComputerContext.Provider value={open}>
      <OpenedComputerContext.Provider value={agent ? agent.id : null}>{children}</OpenedComputerContext.Provider>
      {agent && (
        // The right hand's shared place is another screen than the viewer's own: everything the dialog reads and does
        // goes to the one it was opened for.
        <SeatContext.Provider value={seatOf}>
          <Suspense fallback={null}>
            <LazyComputerDialog
              key={screenId(agent.id, opened?.seat)}
              agent={agent}
              open
              onClose={close}
              {...(opened?.start ? { start: opened.start } : {})}
            />
          </Suspense>
        </SeatContext.Provider>
      )}
    </OpenComputerContext.Provider>
  );
}
