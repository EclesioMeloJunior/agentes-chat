import { openBrowserAsync } from "expo-web-browser";

/**
 * One of our own website's pages the app was opened with but can't show: the in-app browser only. Handing it to the
 * system (`openPage`'s fallback, features/ai/parts.tsx) would give a link the app is verified for back to the app, in a
 * loop. Its own module: the links opened at launch (`openWebPath`, `+native-intent`) need nothing else of the AI
 * screens' pieces.
 */
export function openOwnPage(href: string) {
  setTimeout(() => void openBrowserAsync(href).catch(() => undefined), 0);
}
