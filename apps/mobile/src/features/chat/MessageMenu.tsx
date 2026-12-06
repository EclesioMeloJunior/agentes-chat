import { usePinMessage, useResolveComment, useToggleReaction } from "@agenteschat/client";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useCallback, useImperativeHandle, useRef, useState } from "react";
import { useScreenReaderOn } from "@/lib/screen-reader";
import { useToast } from "@/ui";
import { type MenuItem, SystemMenu, SystemMenuActions } from "@/ui/SystemMenu";
import { useOrgId } from "../shared/hooks";
import { QUICK_REACTIONS } from "./logic";
import { useRowDirectory, useRowMeId } from "./row-data";
import { useRowEnv } from "./row-env";
import { type MessageAction, type MessageActionHands, type MessageActionsContext, messageActionsOf } from "./sheets";

const noop = () => {};

/** A message still on its way has no reactions: the server doesn't know it yet. */
const NO_REACTIONS: readonly string[] = [];

/** A message's action as the system's menu takes it. */
const menuItemOf = (a: MessageAction): MenuItem => ({
  key: a.key,
  label: a.label,
  icon: a.symbol,
  destructive: a.danger,
  onPress: a.onPress ?? noop,
});

/** The writes a menu's actions make, mounted with its actions (`MenuWrites`). */
type Writes = Pick<MessageActionHands, "toggle" | "pin" | "resolve">;

/**
 * A message's row under the system's menu, with the same actions as the app's sheet (`messageActionsOf`): the
 * conversation wraps every row in it, a message still on its way included (its menu holds only what works before the
 * server has it, copying its words), so the row stays mounted when it turns sent.
 *
 * Built only once a finger lands on the row (`onArm`): the list mounts a row each time it scrolls into view, and each
 * built its actions (their queries, its text's charts), what they read (the words, the directory, the toast, the query
 * client) and the system's menu views that only a hold reads. Until then the row has the menu's frame and nothing in
 * it. A hold starts with the finger landing, and its menu shows half a second later, long after the actions are
 * built. With a screen reader on, every menu is built as its row mounts, since its menu also opens without a touch.
 */
export function MessageMenuFor({ context, children }: { context: MessageActionsContext; children: ReactNode }) {
  const reader = useScreenReaderOn();
  const [touched, setTouched] = useState(false);
  const arm = useCallback(() => setTouched(true), []);
  const armed = touched || reader;
  return (
    <SystemMenu actions={armed ? <BuiltMenu context={context} /> : null} onArm={armed ? undefined : arm}>
      {children}
    </SystemMenu>
  );
}

/** The menu's actions and their writes, once a finger landed on the row (`MessageMenuFor`). */
function BuiltMenu({ context }: { context: MessageActionsContext }) {
  const { t } = useRowEnv();
  const orgId = useOrgId();
  const meId = useRowMeId();
  const dir = useRowDirectory();
  const toast = useToast();
  const qc = useQueryClient();
  const writes = useRef<Writes | null>(null);
  // The system closes its menu by itself: nothing to close before an action.
  const actions = messageActionsOf(context, noop, {
    t,
    orgId,
    meId,
    dir,
    toast,
    qc,
    toggle: (input, options) => writes.current?.toggle(input, options),
    pin: (input, options) => writes.current?.pin(input, options),
    resolve: (input, options) => writes.current?.resolve(input, options),
  });
  return (
    <>
      <MenuWrites messageId={context.message.id} into={writes} />
      <SystemMenuActions
        palette={{
          label: t("mobile.chat.react"),
          items: context.message.local ? NO_REACTIONS : QUICK_REACTIONS,
          onPick: actions.react,
        }}
        groups={actions.groups.map((g) => g.map(menuItemOf))}
      />
    </>
  );
}

/** The menu's writes, mounted with its actions: a row nobody holds never subscribes to them. */
function MenuWrites({ messageId, into }: { messageId: string; into: RefObject<Writes | null> }) {
  const orgId = useOrgId();
  const toggle = useToggleReaction(orgId, messageId).mutate;
  const pin = usePinMessage(orgId).mutate;
  const resolve = useResolveComment(orgId).mutate;
  useImperativeHandle(into, () => ({ toggle, pin, resolve }), [toggle, pin, resolve]);
  return null;
}
