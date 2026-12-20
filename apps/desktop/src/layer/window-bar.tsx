/**
 * The window's top bar on the app layer (ADR 0306): where the layer covers the window's top, its 48pt are the window's
 * bar, a strip that drags it as the site's own title bar does. A Mac draws its buttons over it; on Windows, where the
 * window has no title bar of the system's, the layer draws them too, the kit's `WindowButtons`, as the site and its
 * cover do. Neither while the system's own title bar is back (`data-system-bar`, title_bar.rs).
 */
import { useWindowLook, WindowButtons } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { useHost } from "../app";
import type { WindowButton } from "../host/types";

/** The window's top 48pt are the layer's own: it keeps them free and drags the window by them. */
export function useWindowBar(): boolean {
  const host = useHost();
  const look = useWindowLook();
  return host.platform === "mac" || (host.platform === "windows" && !look.systemBar);
}

/**
 * Windows' minimize, maximize and close over the layer, in the window's top right corner, over every screen of it:
 * white over the first run's sky (`onSky`).
 */
export function LayerWindowButtons({ onSky }: { onSky?: boolean }) {
  const { t } = useTranslation();
  const host = useHost();
  const look = useWindowLook();
  if (host.platform !== "windows" || look.systemBar || look.fullScreen) return null;
  const press = (button: WindowButton) => () => void host.windowButton(button).catch(() => {});
  return (
    <WindowButtons
      words={{
        minimize: t("desktop.windowButtons.minimize"),
        maximize: t("desktop.windowButtons.maximize"),
        restore: t("desktop.windowButtons.restore"),
        close: t("desktop.common.close"),
      }}
      maximized={look.maximized}
      inactive={look.inactive}
      onDark={onSky}
      onMinimize={press("minimize")}
      onMaximize={press("maximize")}
      onClose={press("close")}
    />
  );
}
