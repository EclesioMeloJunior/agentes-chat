import { type CallRecordingCard, type Message, useApi } from "@agenteschat/client";
import { recordingDurationOf, recordingFileName, recordingStateOf } from "@agenteschat/client/lib/call-card";
import { taskClock } from "@agenteschat/client/lib/task-manager";
import { Button, Card, CardHeader, Notice, PixelSpinner, VideoPlayer } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { useArtifactDownload } from "@/components/artifacts/ArtifactActions";
import { useVideoLabels } from "@/components/artifacts/FileView";
import { useMaybeArtifactViewer } from "@/components/artifacts/viewer-context";
import { useOrg } from "@/components/org-context";

/**
 * A call's recording in its conversation, posted the moment it stops: saving, then the video to watch here,
 * Download and Open (the file viewer); a recording that couldn't be saved says why. Its 16:9 box is there from the
 * first paint in every state, so nothing under it moves when the video arrives.
 */
export function RecordingCard({
  card,
  time,
}: {
  message?: Pick<Message, "id" | "channelId">;
  card: CallRecordingCard;
  /** Posted with no sender: its time leads its facts. */
  time?: string;
}) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const api = useApi();
  const labels = useVideoLabels();
  const download = useArtifactDownload();
  const viewer = useMaybeArtifactViewer();
  const state = recordingStateOf(card);
  const name = recordingFileName(card.startedAt);
  const facts = [
    ...(time ? [time] : []),
    ...(card.by ? [card.by.name] : []),
    taskClock(recordingDurationOf(card)),
  ].join(" · ");
  const artifactId = state === "ready" ? card.artifactId : null;
  return (
    <Card
      className="call-recording"
      aria-label={t("callRecording.titleOf", { title: card.title || t("callRecording.title") })}
    >
      <CardHeader
        icon="recordCall"
        title={card.title ? `${t("callRecording.title")}: ${card.title}` : t("callRecording.title")}
        subtitle={facts}
      />
      <div className="call-recording__box" data-state={state}>
        {artifactId ? (
          <VideoPlayer
            src={api.artifacts.fileUrl(org.id, artifactId)}
            name={name}
            ratio={card.width && card.height ? card.width / card.height : 16 / 9}
            labels={labels}
            onOpen={viewer ? () => viewer.open(artifactId) : undefined}
          />
        ) : state === "processing" ? (
          <p className="call-recording__state ac-iconline" role="status">
            <PixelSpinner size={14} />
            <span>{t("callRecording.saving")}</span>
          </p>
        ) : (
          <div className="call-recording__why">
            <Notice tone="warn" icon="alert">
              {t(`callRecording.failed.${card.reason ?? "other"}`)}
            </Notice>
          </div>
        )}
      </div>
      {artifactId && (
        <div className="ac-acts">
          <Button
            size="sm"
            icon="download"
            onClick={() => void download.save({ id: artifactId, kind: "file", title: name })}
          >
            {t("callRecording.download")}
          </Button>
          {viewer && (
            <Button size="sm" variant="ghost" onClick={() => viewer.open(artifactId)}>
              {t("callRecording.open")}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
