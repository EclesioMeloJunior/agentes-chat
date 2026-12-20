import { formatBytes } from "@agenteschat/client/lib/files";
import { Button, Card, ComputerPortrait, type PortraitKind, ProviderLogo } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { DownloadButtons, useDesktopDownloads } from "@/components/devices/parts";
import { useDesktopHere } from "@/hooks/useDesktopHere";
import { inDesktopApp } from "@/lib/desktop";
import { usePhoneStores } from "@/lib/phone-apps";
import "./apps-download.css";

/**
 * Configurações › Apps do agentes.chat: the desktop app for the computer this page is open on (its build, version and
 * size, the other systems in a menu, the public `/download` page for the install steps), and the phone apps
 * (`usePhoneStores`). Inside the desktop app, the computer part says so instead of offering it or its steps again.
 */
export function AppsDownloadSection() {
  const { t, i18n } = useTranslation();
  const here = useDesktopHere();
  const { latest, mine } = useDesktopDownloads();
  const release = mine ? latest[mine.id].data : null;
  const kind: PortraitKind = here?.target === "windows" ? "windows" : here?.target === "linux" ? "linux" : "mac";
  const inApp = inDesktopApp();
  const stores = usePhoneStores();
  return (
    <div className="gapps">
      <Card aria-labelledby="gapps-computer">
        <div className="gapps__words">
          <div className="gapps__head">
            <span className="gapps__mark" aria-hidden="true">
              <ComputerPortrait kind={kind} state="online" />
            </span>
            <h2 id="gapps-computer" className="gapps__title">
              {t("appsDownload.computer")}
            </h2>
          </div>
          <p className="gapps__text">{t(inApp ? "appsDownload.inApp" : "appsDownload.computerText")}</p>
        </div>
        {!inApp && (
          <div className="ac-acts">
            <DownloadButtons primary />
            {release && (
              <span className="gapps__meta">
                {release.size
                  ? t("install.page.versionSize", {
                      version: release.version,
                      size: formatBytes(i18n.language, release.size),
                    })
                  : t("install.page.version", { version: release.version })}
              </span>
            )}
          </div>
        )}
        {/* In the app: nothing to install here, so no steps beside "already in the app". */}
        {!inApp && (
          <a className="ac-link gapps__more" href="/download" target="_blank" rel="noopener noreferrer">
            {t("appsDownload.howTo")}
          </a>
        )}
      </Card>
      {stores.length > 0 && (
        <Card aria-labelledby="gapps-phone">
          <div className="gapps__words">
            <div className="gapps__head">
              <span className="gapps__mark" aria-hidden="true">
                {stores.some((s) => s.mark === "apple") && <ComputerPortrait kind="iphone" state="online" />}
                <ComputerPortrait kind="android" state="online" />
              </span>
              <h2 id="gapps-phone" className="gapps__title">
                {t("appsDownload.phone")}
              </h2>
            </div>
            <p className="gapps__text">{t("appsDownload.phoneText")}</p>
          </div>
          <div className="ac-acts">
            {stores.map((s) => (
              <Button key={s.id} asChild size="sm">
                <a href={s.href} target="_blank" rel="noopener noreferrer">
                  <ProviderLogo id={s.mark} size="xs" />
                  {t(`appsDownload.${s.id}`)}
                </a>
              </Button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
