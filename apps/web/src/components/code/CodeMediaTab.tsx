import { useArtifact } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { relativeTime } from "@agenteschat/client/lib/format";
import { Button, PixelSpinner } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { useArtifactDownload } from "@/components/artifacts/ArtifactActions";
import { FileView } from "@/components/artifacts/FileView";
import type { PhoneMediaRef } from "@/components/browser/screen-panel";
import { useOrg } from "@/components/org-context";

/**
 * A phone's recording or screenshot in a tab of its code session (ADR 0215 §18), opened from its line in the
 * conversation, never by itself: a bar like a file tab's head (the phone, when it was taken, "Download") over the file,
 * drawn as the Drive draws it (the video player, or the picture with its zoom).
 */
export function CodeMediaTab({ media }: { media: PhoneMediaRef }) {
  const { t, i18n } = useTranslation();
  const { org } = useOrg();
  const artifact = useArtifact(org.id, media.id, media.version);
  const download = useArtifactDownload();
  const a = artifact.data;
  if (artifact.isPending)
    return (
      <div className="code-media__wait" role="status">
        <PixelSpinner size={24} />
        {t("codeSessions.files.opening")}
      </div>
    );
  if (!a) return <p className="code-empty">{errorText(t, artifact.error)}</p>;
  return (
    <div className="code-media">
      <div className="code-fhead">
        <span className="code-media__phone">{media.capture.device}</span>
        <span className="code-fhead__n">{relativeTime(t, i18n.language, a.createdAt)}</span>
        <span className="code-fhead__r">
          <Button
            size="sm"
            variant="ghost"
            icon="download"
            onClick={() => void download.save(a, undefined, a.shownVersion, a.content)}
          >
            {t("codeSessions.media.download")}
          </Button>
        </span>
      </div>
      <div className="code-media__body">
        {a.content.kind === "file" ? (
          <FileView content={a.content} artifactId={a.id} version={a.shownVersion} title={a.title} />
        ) : (
          <p className="code-empty">{t("files.previewFailed")}</p>
        )}
      </div>
    </div>
  );
}
