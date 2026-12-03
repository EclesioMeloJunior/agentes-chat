import { useMemo } from "react";
import { appHeaders, useSessionCookie } from "@/lib/auth";
import { type PhotoSource, photoSource } from "@/lib/photo";
import { serverUrl } from "@/lib/server";

/** A person's photo (`avatarUrl` or `image`) as the avatar loads it, with the session when it is ours. */
export function usePersonPhoto(url: string | null | undefined): PhotoSource | null {
  const cookie = useSessionCookie();
  // Stable per URL and session, so the image isn't fetched again on every render. Ours waits for the session's cookie
  // (a launch can draw from the saved copy before it is read): asked for without it, the picture is refused.
  return useMemo(() => {
    const source = photoSource(url, serverUrl(), appHeaders(cookie ?? ""));
    return source?.headers && cookie === undefined ? null : source;
  }, [url, cookie]);
}
