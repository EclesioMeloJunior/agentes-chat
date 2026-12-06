import type { ArtifactRef } from "@agenteschat/client";
import { filesShown } from "@agenteschat/client/lib/artifacts";
import { useTranslation } from "react-i18next";
import { ArtifactCard } from "@/components/artifacts/ArtifactCard";
import { ImageSet, useMaybeArtifactViewer } from "@/components/artifacts/viewer-context";
import { ChatCommentsLine } from "@/components/live/media/ViewerBits";

/**
 * A message's files as tiles, the first `MESSAGE_FILES_SHOWN` of them, then a "+ N files" tile that opens the viewer on
 * the next one, to page through them all: each tile loads its own details, so a message with dozens loads only the
 * shown ones. Under them, the comments line of a picture, a video or a PDF people talk about (ADR 0208).
 */
export function MessageFileCards({ refs }: { refs: ArtifactRef[] }) {
  const { t } = useTranslation();
  // The plain viewer: `useArtifactViewer` inside `ImageSet` would swap the whole set for the message's pictures.
  const viewer = useMaybeArtifactViewer();
  const shown = refs.slice(0, filesShown(refs.length));
  const hidden = refs.length - shown.length;
  const openRest = () => {
    const first = refs.slice(shown.length).find((r) => !r.deleted);
    const set = refs.flatMap((r) => (r.deleted ? [] : [{ id: r.id, version: r.version }]));
    if (first) viewer?.open(first.id, first.version, set);
  };
  return (
    <>
      <ImageSet refs={refs}>
        <div className="artifact-cards">
          {shown.map((r) => (
            <ArtifactCard key={`${r.id}@${r.version}`} artifact={r} alone={refs.length === 1} />
          ))}
          {hidden > 0 && (
            <button type="button" className="artifact-tile artifact-tile--more" onClick={openRest}>
              {t("artifacts.moreFiles", { count: hidden })}
            </button>
          )}
        </div>
      </ImageSet>
      {shown.map((r) =>
        r.deleted ? null : <ChatCommentsLine key={`talk:${r.id}`} artifactId={r.id} version={r.version} />,
      )}
    </>
  );
}
