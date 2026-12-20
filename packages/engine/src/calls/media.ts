import { type MediaInput, VoiceServiceError } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import { ConflictError, ForbiddenError, ValidationError } from "../errors";
import { type CallsDeps, callFor, PERSON_PUBLISH, personName } from "./calls";
import { recorderAuth } from "./recordings";
import type { MediaRequest, MediaResponse } from "./types";

const { callParticipants } = schema;

/**
 * One step of a person's media session in an `sfu` call (ADR 0298): checked here (the call is live and the person is
 * in it or on the way), then handed to the voice service, which owns the media server and refuses any track outside this call.
 * `call.media_gone`: the service no longer knows the session, so the device opens a new one.
 */
export async function callMediaStep(
  deps: CallsDeps,
  userId: string,
  orgId: string,
  callId: string,
  request: MediaRequest,
): Promise<MediaResponse> {
  const { call } = await callFor(deps, userId, orgId, callId);
  if (call.state !== "live") throw new ConflictError("This call has ended", "call.ended");
  const [me] = await deps.db
    .select({ state: callParticipants.state })
    .from(callParticipants)
    .where(and(eq(callParticipants.callId, call.id), eq(callParticipants.userId, userId)));
  // A join on its way (`joining`) takes its steps too: its first `open` is how it reaches the call.
  if (me?.state !== "in" && me?.state !== "joining") throw new ForbiddenError("You aren't in this call", "call.not_in");
  return await mediaStep(deps, call, {
    identity: `u:${userId}`,
    name: await personName(deps.db, userId),
    publish: PERSON_PUBLISH,
    request,
  });
}

/** The hidden recording view's media steps: receive-only, opened by the recording's secret while it is live. */
export async function recorderMediaStep(deps: CallsDeps, token: string, request: MediaRequest): Promise<MediaResponse> {
  const { recording, call } = await recorderAuth(deps, token);
  return await mediaStep(deps, call, {
    identity: `r:${recording.id}`,
    name: "",
    publish: { audio: false, video: false, screen: false },
    request,
  });
}

async function mediaStep(
  deps: CallsDeps,
  call: { orgId: string; id: string },
  input: MediaInput,
): Promise<MediaResponse> {
  try {
    return await deps.voice.media(call.orgId, call.id, input);
  } catch (error) {
    if (!(error instanceof VoiceServiceError)) throw error;
    if (error.status === 404) throw new ConflictError("The call's media was reset, reconnecting", "call.media_gone");
    if (error.code === "media_replaced") {
      throw new ConflictError("You joined this call from another device", "call.media_replaced");
    }
    if (error.code === "call_full") {
      throw new ConflictError("This call has as many people as it can take", "call.media_full");
    }
    if (error.status === 409) throw new ConflictError("Another media step is still running", "call.media_busy");
    if (error.status >= 400 && error.status < 500) {
      throw new ValidationError("The media server refused this step", "call.media_refused");
    }
    // The service or its media server failed (5xx) or is unreachable: `call.service_down`, the device rebuilds.
    throw error;
  }
}
