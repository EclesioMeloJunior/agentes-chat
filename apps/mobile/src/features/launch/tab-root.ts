import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { afterLaunch } from "@/lib/after-launch";

/**
 * The hidden tabs waiting to draw, one per idle moment. Released in the same moment, Drive, Agentes, Caixa and Buscar
 * rendered as one batch right after the splash left, a long stretch of the JavaScript thread while the person
 * starts to scroll or tap the home.
 */
const waiting: (() => void)[] = [];
let drawing = false;

function drawNext() {
  const next = waiting.shift();
  if (!next) {
    drawing = false;
    return;
  }
  next();
  // The next one after this one's render (a frame later), at the idle moment after it.
  requestAnimationFrame(() => afterLaunch(drawNext));
}

/** `draw` runs on its turn; the returned function gives the turn up (the tab was shown before it came). */
function takeTurn(draw: () => void): () => void {
  waiting.push(draw);
  if (!drawing) {
    drawing = true;
    afterLaunch(drawNext);
  }
  return () => {
    const at = waiting.indexOf(draw);
    if (at >= 0) waiting.splice(at, 1);
  };
}

/**
 * Whether a tab other than Conversas draws its screen yet: once the tab is first shown, or once the app is in view and
 * the JavaScript thread has a moment (`afterLaunch`), one hidden tab per moment (`takeTurn`), whichever comes first. The
 * system's tabs mount every tab's root at launch, and drawn then Drive, Agentes, Caixa and Buscar competed with
 * Conversas for the JavaScript thread and the network. Drawn after the launch, still hidden, the tab is ready by the
 * time it is opened, its scroll view in place before the system shows it (the large title folds with the scroll view it
 * finds there). A link straight to the tab focuses it: it draws at once.
 *
 * `ahead` false: never drawn ahead, only once shown. On the iPhone's toolbar Drive, Agents and Inbox open in sheets
 * that draw their own screens, their tabs hidden: their roots drawn after the launch were work for nothing there. What
 * the Drive and Inbox sheets open on is still read after the launch there, by a leaf that draws nothing
 * (`SectionListsAhead`, in the tabs' layout). A root that comes into focus all the same (a link that went around the
 * app's router) still draws at once, and its docked form lands on Chats with its sheet up (`useDockedRoot`).
 */
export function useTabRootShown(ahead = true): boolean {
  const focused = useIsFocused();
  const [shown, setShown] = useState(focused);
  if (focused && !shown) setShown(true);
  useEffect(() => (shown || !ahead ? undefined : takeTurn(() => setShown(true))), [shown, ahead]);
  return shown || focused;
}
