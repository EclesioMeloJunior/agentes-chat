import { type ReactNode, useEffect, useState } from "react";
import { afterLaunch } from "@/lib/after-launch";

/**
 * Whether work that can wait for the app to be in view may start (`afterLaunch`: the splash has left and the JavaScript
 * thread has a moment).
 */
export function useAfterLaunch(): boolean {
  const [due, setDue] = useState(false);
  useEffect(() => afterLaunch(() => setDue(true)), []);
  return due;
}

/**
 * Draws `children` once the app is in view (`useAfterLaunch`): for leaves whose hooks start work from their first
 * render (a query, a registration), so the first screen's own work goes first. Only this wrapper draws again when it
 * comes, never the screen around it.
 */
export function AfterLaunch({ children }: { children: ReactNode }) {
  return useAfterLaunch() ? children : null;
}
