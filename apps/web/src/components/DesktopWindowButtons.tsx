import { useWindowLook, WindowButtons } from "@agenteschat/ui";
import type { i18n as I18n } from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider, useTranslation } from "react-i18next";
import { windowButton } from "@/lib/desktop";

/**
 * The window's minimize, maximize and close where the site draws them (the desktop app on Windows, ADR 0306): the
 * kit's `WindowButtons` in the window's top right corner, over the title bar in the workspace and over the drag strip
 * everywhere else. None while the system's own title bar shows (`data-system-bar`) or in full screen.
 */
export function DesktopWindowButtons() {
  const { t } = useTranslation();
  const look = useWindowLook();
  if (look.systemBar || look.fullScreen) return null;
  return (
    <WindowButtons
      words={{
        minimize: t("shell.titleBar.minimize"),
        maximize: t("shell.titleBar.maximize"),
        restore: t("shell.titleBar.restore"),
        close: t("common.close"),
      }}
      maximized={look.maximized}
      inactive={look.inactive}
      onMinimize={() => windowButton("minimize")}
      onMaximize={() => windowButton("maximize")}
      onClose={() => windowButton("close")}
    />
  );
}

/**
 * In a root of their own beside the app's: no route, error screen or provider that fails takes the window's buttons
 * away, and with them the only way to close the window but the keyboard's.
 */
export function mountWindowButtons(i18n: I18n) {
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(host).render(
    <I18nextProvider i18n={i18n}>
      <DesktopWindowButtons />
    </I18nextProvider>,
  );
}
