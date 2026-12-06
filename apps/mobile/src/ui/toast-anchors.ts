/**
 * What sits at the foot of the screen, which Android's snackbar keeps over (`useToastAnchor` in ui/Toast.tsx), and how
 * high the snackbar stands for it as the keyboard moves. Pure (no React Native import), so it is unit-tested.
 */

/**
 * What sits at the bottom of the screen, which Android's snackbar keeps over (Material 3 stacks it over the bottom bar,
 * a FAB and a docked bar). `height`: its top, in points over the window's bottom edge, with the keyboard down (a tab
 * root's: the navigation bar's 80 over the system's navigation inset, the work line on it; a FAB's: its own top over
 * all that). `ridesKeyboard`: it rises with the keyboard (a composer's dock), so the snackbar keeps over it there too;
 * otherwise the keyboard covers it and the snackbar keeps over the keyboard. `keyboardLift`: how much less than the
 * keyboard's height a riding one rises by, the `opened` offset of the `KeyboardStickyView` that carries it (what of it
 * drops behind the keys: a docked bar's home-indicator room); none, it rises by the keyboard's whole height (a
 * `KeyboardAvoidingView`'s padding).
 */
export interface ToastAnchor {
  height: number;
  ridesKeyboard?: boolean;
  keyboardLift?: number;
}

/** Every anchor published now, in the order they came. */
const anchors: ToastAnchor[] = [];
/**
 * The same anchors as they are read: a new list only when one comes or goes, so every read in between is the same
 * list (`useSyncExternalStore`'s snapshot, and what the snackbar's worklet is made from).
 */
let published: readonly ToastAnchor[] = [];
const listeners = new Set<() => void>();

function changed() {
  published = [...anchors];
  for (const listener of listeners) listener();
}

/** Publishes `anchor` until the function it returns takes it back: each publish its own, however alike. */
export function publishAnchor(anchor: ToastAnchor): () => void {
  const entry = { ...anchor };
  anchors.push(entry);
  changed();
  return () => {
    const at = anchors.indexOf(entry);
    if (at < 0) return;
    anchors.splice(at, 1);
    changed();
  };
}

/** Calls `listener` each time an anchor comes or goes, until the function it returns. */
export function onAnchors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The anchors published now: the same list until one comes or goes. */
export const publishedAnchors = (): readonly ToastAnchor[] => published;

/**
 * What Android's snackbar keeps its gap over, in points over the window's bottom edge: the system's navigation, the
 * keyboard while it is up, and each anchor where it stands now. So with the keyboard up a composer that rode up above
 * it counts, not a taller FAB the keyboard covers (a list's FAB and a conversation's composer side by side on a wide
 * screen). `keyboard` and `progress` are keyboard-controller's values: the height, negative while up, which edge to edge
 * already reaches from the window's bottom edge (the system's navigation is under it, never added to it), and how far
 * the keyboard has come in (0 to 1). A riding anchor stands where its sticky view carries it: its height, plus the
 * keyboard's less its `keyboardLift` in the share the keyboard has come in (`KeyboardStickyView`'s own offset rule,
 * which the conversation reads as `composerLift`). A worklet.
 */
export function snackbarFloor(
  shown: readonly ToastAnchor[],
  keyboard: number,
  progress: number,
  navigation: number,
): number {
  "worklet";
  const keyboardUp = -keyboard;
  let floor = Math.max(navigation, keyboardUp);
  for (let i = 0; i < shown.length; i++) {
    const anchor = shown[i];
    if (anchor === undefined) continue;
    const top =
      anchor.ridesKeyboard === true
        ? anchor.height + Math.max(0, keyboardUp - (anchor.keyboardLift ?? 0) * progress)
        : anchor.height;
    if (top > floor) floor = top;
  }
  return floor;
}
