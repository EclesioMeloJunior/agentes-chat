import { openBrowserAsync, WebBrowserPresentationStyle } from "expo-web-browser";
import { Linking } from "react-native";

/**
 * A page of another site, in the system's in-app browser as a sheet over the conversation (iOS: Safari's view in a
 * page sheet, pulled down or its X to leave, the app still behind it; Android: a custom tab), so a link never takes
 * the person out of the app; the system's own browser only when that can't open.
 */
export function openLink(href: string) {
  void openBrowserAsync(href, {
    presentationStyle: WebBrowserPresentationStyle.PAGE_SHEET,
    dismissButtonStyle: "close",
  }).catch(() => Linking.openURL(href).catch(() => undefined));
}
