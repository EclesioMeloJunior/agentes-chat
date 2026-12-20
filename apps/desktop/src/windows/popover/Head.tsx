/**
 * The popover's head: this computer's portrait (its state's colour), its name and, with more than one, how many
 * things need the person. With nothing of this computer at work (no workspace uses it, no server runs here):
 * the app's face, the server open in the window, and what waits for the person there.
 */
import type { ComputerState } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { BrandFace, MacPortrait } from "../../ui/bits";

export function PopHead({ name, portrait, needs }: { name: string; portrait: ComputerState; needs: number | null }) {
  const { t } = useTranslation();
  return (
    <header className="dk-trayhead">
      <span className="dk-trayhead__pic">
        <MacPortrait state={portrait} size={48} />
      </span>
      <span className="dk-trayhead__text">
        <b>{name}</b>
        {needs !== null && <small data-tone="warn">{t("desktop.tray.needsYou", { count: needs })}</small>}
      </span>
    </header>
  );
}

/** Nothing here at work: the way in, and what waits there. */
export function BrandHead({ name, waiting }: { name: string; waiting: number }) {
  const { t } = useTranslation();
  return (
    <header className="dk-trayhead">
      <span className="dk-trayhead__pic">
        <BrandFace size="md" />
      </span>
      <span className="dk-trayhead__text">
        <b>{name}</b>
        {waiting > 0 && <small data-tone="warn">{t("desktop.tray.waiting", { count: waiting })}</small>}
      </span>
    </header>
  );
}
