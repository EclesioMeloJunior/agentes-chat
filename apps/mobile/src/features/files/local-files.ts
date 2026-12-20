import { type ArtifactRef, keys, type Message } from "@agenteschat/client";
import { noAnswer } from "@agenteschat/client/lib/errors";
import type { QueryClient } from "@tanstack/react-query";

/**
 * Files of mine on their way up, on the message the conversation shows the moment I send (`meta.localFiles`), before
 * the server has them: the photos, videos and files drawn from the phone while they upload, then the message goes
 * with them and the server's copy takes its place.
 */
export interface LocalFile {
  uri: string;
  name: string;
  type: string;
  size?: number;
  /** A photo's or video's own size in pixels: it shows in its shape. */
  width?: number;
  height?: number;
  /** A video's length in seconds. */
  duration?: number;
  /** Up already, as this Drive file: a later try of its message sends only the files still without one. */
  ref?: ArtifactRef;
}

export const LOCAL_FILES = "localFiles";

export function localFilesOf(meta: Message["meta"] | undefined): LocalFile[] {
  const raw = (meta as Record<string, unknown> | null | undefined)?.[LOCAL_FILES];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (f): f is LocalFile =>
      typeof f === "object" &&
      f !== null &&
      typeof (f as LocalFile).uri === "string" &&
      typeof (f as LocalFile).type === "string",
  );
}

/** The message's `meta` as it goes, its files up: their refs in place of the phone's own copies. */
export function withSentFiles(meta: Message["meta"] | undefined, refs: ArtifactRef[]): Record<string, unknown> {
  const { [LOCAL_FILES]: _local, ...rest } = (meta ?? {}) as Record<string, unknown>;
  return { ...rest, artifacts: refs };
}

/**
 * A message's files from the phone, up to the server side by side (`upload`, one file), before the message goes with
 * them. One that went up before (its `ref`) never goes again: each that goes up is kept on the message's copy in its
 * conversation, and `keep` hears it (the outbox's copy), so a later try sends only the rest. Answers their refs in
 * order, or throws once each had its try: a refusal before no answer, since waiting for the connection can't make that
 * one go. Only no answer at all (`noAnswer`) leaves the message waiting: a `TypeError` of the phone's own (a file it
 * couldn't read) would read as a dropped connection (`sendWaits`) and hold it, and every message behind it, for good.
 */
export async function uploadMessageFiles(
  qc: QueryClient,
  orgId: string,
  local: Message,
  upload: (file: LocalFile) => Promise<ArtifactRef>,
  keep?: (next: Message) => void,
): Promise<ArtifactRef[]> {
  const files = [...localFilesOf(local.meta)];
  const kept = () => {
    const now = [...files];
    qc.setQueryData<Message[]>(keys.messages(orgId, local.channelId), (list) =>
      list?.map((m) =>
        m.local && m.clientId === local.clientId ? { ...m, meta: { ...m.meta, [LOCAL_FILES]: now } } : m,
      ),
    );
    keep?.({ ...local, meta: { ...local.meta, [LOCAL_FILES]: now } });
  };
  const results = await Promise.allSettled(
    files.map(async (file, i) => {
      if (file.ref) return file.ref;
      const ref = await upload(file);
      files[i] = { ...file, ref };
      kept();
      return ref;
    }),
  );
  const failures = results.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
  if (failures.length === 0) return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failure = failures.find((e) => !noAnswer(e)) ?? failures[0];
  throw failure instanceof TypeError && !noAnswer(failure) ? new Error(failure.message, { cause: failure }) : failure;
}

/** A photo's or video's width over its height, kept between 1:4 and 4:1 (as a picture's on a message). */
export function localRatio(f: Pick<LocalFile, "width" | "height">): number | undefined {
  if (!f.width || !f.height) return undefined;
  return Math.min(4, Math.max(0.25, f.width / f.height));
}

export const isLocalMedia = (f: Pick<LocalFile, "type">) => f.type.startsWith("image/") || f.type.startsWith("video/");
