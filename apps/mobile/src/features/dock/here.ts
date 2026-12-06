import { liquidHere } from "@/ui/Glass";
import { useWide } from "@/ui/TwoPane";

/**
 * Where the system's bottom toolbar can stand in the tab bar's place: where the system has Liquid Glass (iOS 26 on),
 * the glass it is drawn in. Everywhere else the system's own tab bar stays, each platform's model: Material's
 * navigation bar on Android, UIKit's tab bar before iOS 26.
 */
export const DOCK_HERE = liquidHere;

/**
 * The tab roots have the system's bottom toolbar (`SectionBar`) instead of the tab bar: an iPhone where the system has
 * Liquid Glass, at compact width. A wide window (an iPad, an unfolded iPhone Duo) keeps the system's tab bar.
 */
export function useDocked(): boolean {
  const wide = useWide();
  return DOCK_HERE && !wide;
}
