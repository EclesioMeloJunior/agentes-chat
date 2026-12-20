import { openSfu, type SfuSession as SharedSession } from "@agenteschat/client";

/** The shared media engine (`packages/client/src/calls/sfu.ts`) with the phone's tracks. */
export type SfuSession = SharedSession<MediaStreamTrack>;
export type OpenSfu = typeof openSfu<MediaStreamTrack>;
export { openSfu };
