import { createFileRoute } from "@tanstack/react-router";
import { CallPage } from "@/calls/CallPage";

/** A conversation's call on a page of its own: the tiles as big as the room allows, its chat or its people beside them. */
export const Route = createFileRoute("/org/$orgId/call/$channelId")({
  component: function Call() {
    const { channelId } = Route.useParams();
    return <CallPage key={channelId} channelId={channelId} />;
  },
});
