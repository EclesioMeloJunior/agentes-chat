import { type CallWork, useArtifact, useLivePeers } from "@agenteschat/client";
import { KIND_ICON } from "@agenteschat/client/lib/artifacts";
import { stageAgentPeer } from "@agenteschat/client/lib/call-room";
import { Button, Icon } from "@agenteschat/ui";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { EDITORS, EditorSkeleton } from "@/components/live/LiveFilePage";
import { useOpenLive } from "@/components/live/open";
import { FollowingIsland } from "@/components/live/peers";
import { useLiveRoomWeb } from "@/components/live/useLiveRoomWeb";
import { useOrg } from "@/components/org-context";
import { useCallName } from "./CallTile";
import "@/components/live/live.css";

const noop = () => {};

/**
 * An agent's live file on the call's stage (ADR 0298): the real file, read-only, following the agent's cursor as it
 * works, with the live files' island (Stop looks around on one's own), and Open the file to edit beside it.
 */
export default function CallWorkView({ work }: { work: CallWork }) {
  const { t, i18n } = useTranslation();
  const { org } = useOrg();
  const open = useOpenLive();
  const name = useCallName()("agent", work.agentId);
  const artifact = useArtifact(org.id, work.fileId).data;
  const live = useLiveRoomWeb(org.id, work.fileId, { kind: work.kind });
  const peers = useLivePeers(live.room);
  const agent = stageAgentPeer(peers, work.agentId);
  const [stopped, setStopped] = useState(false);
  // Another file, or another agent's: following starts again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per file and agent
  useEffect(() => setStopped(false), [work.fileId, work.agentId]);
  const following = stopped ? null : agent;
  useEffect(() => {
    live.room?.setLocal({ following: following?.clientId ?? undefined });
  }, [live.room, following?.clientId]);
  const Editor = EDITORS[work.kind] ?? null;
  const ready = Boolean(artifact && live.room && live.loaded && Editor);
  const title = artifact?.title ?? "";
  return (
    <section className="call-work" aria-label={t("call.work.label", { name, title })}>
      <header className="call-work__head">
        {/* No name yet (the file still loading): no icon alone on the line of the buttons' words. */}
        {title && (
          <span className="call-work__title ac-iconline">
            <Icon name={KIND_ICON[work.kind]} size={16} />
            <b>{title}</b>
          </span>
        )}
        <span className="call-work__acts">
          {stopped && agent && (
            <Button size="sm" onClick={() => setStopped(false)}>
              {t("call.work.follow", { name })}
            </Button>
          )}
          <Button size="sm" icon="external" onClick={() => open(work.fileId)}>
            {t("call.work.open")}
          </Button>
        </span>
      </header>
      <div className="call-work__file lf-page" data-kind={work.kind} data-compact>
        <div className="lf-stage">
          {following && <FollowingIsland peer={following} onStop={() => setStopped(true)} />}
          {ready && Editor && live.room && artifact ? (
            <div className="lf-editor" data-kind={work.kind}>
              <Editor
                room={live.room}
                orgId={org.id}
                artifact={artifact}
                readOnly
                locale={i18n.language}
                search={{}}
                onSearch={noop}
                following={following}
                onStopFollowing={() => setStopped(true)}
                onSelection={noop}
              />
            </div>
          ) : (
            <EditorSkeleton kind={work.kind} label={t("live.shell.loading")} />
          )}
        </div>
      </div>
    </section>
  );
}
