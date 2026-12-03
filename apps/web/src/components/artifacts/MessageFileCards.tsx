import type { ArtifactRef } from "@agenteschat/client";
import { MESSAGE_FILES_SHOWN } from "@agenteschat/client/lib/artifacts";
import { Button } from "@agenteschat/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArtifactCard } from "@/components/artifacts/ArtifactCard";
import { ImageSet } from "@/components/artifacts/viewer-context";
import { ChatCommentsLine } from "@/components/live/media/ViewerBits";

/**
 * A message's files as tiles, the first `MESSAGE_FILES_SHOWN` of them, then "+ N files" that shows the rest in place:
 * each tile loads its own details, so a message with dozens stays light until asked. Under them, the comments line of
 * a picture, a video or a PDF people talk about (ADR 0208).
 */
export function MessageFileCards({ refs }: { refs: ArtifactRef[] }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const hidden = all ? 0 : Math.max(0, refs.length - MESSAGE_FILES_SHOWN);
  const shown = hidden > 0 ? refs.slice(0, MESSAGE_FILES_SHOWN) : refs;
  return (
    <>
      <ImageSet refs={refs}>
        <div className="artifact-cards">
          {shown.map((r) => (
            <ArtifactCard key={`${r.id}@${r.version}`} artifact={r} alone={refs.length === 1} />
          ))}
        </div>
      </ImageSet>
      {hidden > 0 && (
        <Button size="sm" className="artifact-cards__more" onClick={() => setAll(true)}>
          {t("artifacts.moreFiles", { count: hidden })}
        </Button>
      )}
      {shown.map((r) =>
        r.deleted ? null : <ChatCommentsLine key={`talk:${r.id}`} artifactId={r.id} version={r.version} />,
      )}
    </>
  );
}
