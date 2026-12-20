import { enc, type Requester } from "../api/http";
import { withoutTrailingSlashes } from "../lib/server";
import type {
  CallJoin,
  CallMediaState,
  CallPresence,
  CallPreviewLang,
  CallRecapCard,
  CallRecordingView,
  CallStarted,
  CallTranscriptItem,
  CallView,
  CallVoiceOption,
  MediaRequest,
  MediaResponse,
} from "./types";

/** The calls routes (ADR 0297), `/api/app/organizations/{orgId}/…`. */
export interface CallsApi {
  /** Whether calls show at all in this workspace (the voice service is set up and on for it, and it is paying). */
  available(orgId: string): Promise<{ available: boolean; recording?: boolean }>;
  /** Live calls in conversations I can read: the sidebar's rosters. */
  live(orgId: string): Promise<CallView[]>;
  /** Who is in a live call now; the call's channel only where I may see it (never a DM). */
  presence(orgId: string): Promise<CallPresence[]>;
  get(orgId: string, callId: string): Promise<CallView>;
  /** Starts the conversation's call, or joins the one going on. `clientId` names this tab. */
  start(orgId: string, channelId: string, clientId: string): Promise<CallStarted>;
  /** A fresh join for a call I am in (the old one expired, or the media connection dropped). */
  token(orgId: string, callId: string): Promise<CallJoin>;
  /** Signaling for the call's media on this device (SDP, subscriptions, mic/camera/screen state), for an `sfu` join. */
  media(orgId: string, callId: string, request: MediaRequest): Promise<MediaResponse>;
  leave(orgId: string, callId: string): Promise<void>;
  decline(orgId: string, callId: string): Promise<void>;
  /** I spoke or pressed Stay: the call isn't idle. */
  activity(orgId: string, callId: string): Promise<void>;
  /** My microphone, camera and screen now, for the sidebars of people outside the call. */
  marks(orgId: string, callId: string, media: CallMediaState): Promise<void>;
  inviteAgent(orgId: string, callId: string, agentId: string): Promise<CallView>;
  /** Rings a person into the call on every device of theirs (added to the channel first when I may add them). */
  invitePerson(orgId: string, callId: string, userId: string): Promise<CallView>;
  removeAgent(orgId: string, callId: string, agentId: string): Promise<CallView>;
  /** Stops an agent speaking in the call for everyone (it still listens and answers in the chat), or lets it speak. */
  quietAgent(orgId: string, callId: string, agentId: string, quiet: boolean): Promise<CallView>;
  /** Takes a person out of the call (owners and admins). */
  removePerson(orgId: string, callId: string, userId: string): Promise<CallView>;
  /** Turns a person's microphone off for everyone (owners and admins); they turn it back on themselves. */
  mutePerson(orgId: string, callId: string, userId: string): Promise<CallView>;
  transcript(orgId: string, callId: string): Promise<{ items: CallTranscriptItem[] }>;
  /** "Make tasks" on a recap: one task per action item, once. */
  makeTasks(orgId: string, callId: string): Promise<CallRecapCard>;
  /** Starts recording the call for everyone in it; the server refuses with the cause (`recording.*`). */
  startRecording(
    orgId: string,
    callId: string,
    input: { captions: boolean; theme: "light" | "dark" },
  ): Promise<CallRecordingView>;
  /** Stops it; a recording already stopped answers as it is. */
  stopRecording(orgId: string, callId: string, recordingId: string): Promise<CallRecordingView>;
  voices(orgId: string): Promise<CallVoiceOption[]>;
  /** The address of a voice's sample, for an `<audio>` (same origin on the web). */
  voicePreviewUrl(orgId: string, voiceId: string, lang: CallPreviewLang): string;
}

const org = (orgId: string) => `/api/app/organizations/${enc(orgId)}`;

export function createCallsApi(request: Requester, options: { base?: string } = {}): CallsApi {
  const base = withoutTrailingSlashes(options.base ?? "");
  const call = (orgId: string, callId: string) => `${org(orgId)}/calls/${enc(callId)}`;
  return {
    available: (orgId) => request<{ available: boolean; recording?: boolean }>(`${org(orgId)}/calls/available`),
    live: (orgId) => request<CallView[]>(`${org(orgId)}/calls/live`),
    presence: (orgId) => request<CallPresence[]>(`${org(orgId)}/calls/presence`),
    get: (orgId, callId) => request<CallView>(call(orgId, callId)),
    start: (orgId, channelId, clientId) =>
      request<CallStarted>(`${org(orgId)}/channels/${enc(channelId)}/call`, { json: { clientId } }),
    token: (orgId, callId) => request<CallJoin>(`${call(orgId, callId)}/token`, { json: {} }),
    media: (orgId, callId, body) => request<MediaResponse>(`${call(orgId, callId)}/media/steps`, { json: body }),
    leave: (orgId, callId) => request<void>(`${call(orgId, callId)}/leave`, { json: {} }),
    decline: (orgId, callId) => request<void>(`${call(orgId, callId)}/decline`, { json: {} }),
    activity: (orgId, callId) => request<void>(`${call(orgId, callId)}/activity`, { json: {} }),
    marks: (orgId, callId, media) => request<void>(`${call(orgId, callId)}/media`, { json: media }),
    inviteAgent: (orgId, callId, agentId) => request<CallView>(`${call(orgId, callId)}/agents`, { json: { agentId } }),
    invitePerson: (orgId, callId, userId) => request<CallView>(`${call(orgId, callId)}/people`, { json: { userId } }),
    removeAgent: (orgId, callId, agentId) =>
      request<CallView>(`${call(orgId, callId)}/agents/${enc(agentId)}`, { method: "DELETE" }),
    quietAgent: (orgId, callId, agentId, quiet) =>
      request<CallView>(`${call(orgId, callId)}/agents/${enc(agentId)}/quiet`, { json: { quiet } }),
    removePerson: (orgId, callId, userId) =>
      request<CallView>(`${call(orgId, callId)}/people/${enc(userId)}`, { method: "DELETE" }),
    mutePerson: (orgId, callId, userId) =>
      request<CallView>(`${call(orgId, callId)}/people/${enc(userId)}/mute`, { json: {} }),
    transcript: (orgId, callId) => request<{ items: CallTranscriptItem[] }>(`${call(orgId, callId)}/transcript`),
    makeTasks: (orgId, callId) => request<CallRecapCard>(`${call(orgId, callId)}/recap/tasks`, { json: {} }),
    startRecording: (orgId, callId, input) =>
      request<CallRecordingView>(`${call(orgId, callId)}/recordings`, { json: input }),
    stopRecording: (orgId, callId, recordingId) =>
      request<CallRecordingView>(`${call(orgId, callId)}/recordings/${enc(recordingId)}`, { method: "DELETE" }),
    voices: (orgId) => request<CallVoiceOption[]>(`${org(orgId)}/voices`),
    voicePreviewUrl: (orgId, voiceId, lang) => `${base}${org(orgId)}/voices/${enc(voiceId)}/preview?lang=${lang}`,
  };
}
