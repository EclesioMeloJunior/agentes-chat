import type { Artifact, ArtifactKind } from "@agenteschat/client";
import { KIND_ICON } from "@agenteschat/client/lib/artifacts";
import { fileIcon } from "@agenteschat/client/lib/files";
import type { AgentColor, IconName } from "@agenteschat/ui";

/** Each kind's color in its mark's dither (the agents' colors): what a file is, told at a glance. Others: graphite. */
export const MARK_COLOR: Partial<Record<string, AgentColor>> = {
  image: "rose",
  video: "violet",
  document: "sky",
  table: "green",
  spreadsheet: "green",
  slides: "amber",
  canvas: "indigo",
  diagram: "indigo",
  page: "teal",
  code: "teal",
};

/** The color of a kind's mark (`KindMark`), by its icon. */
export const markColor = (icon: string): AgentColor => MARK_COLOR[icon] ?? "graphite";

/** The kind's icon; uploaded files by their name (a list has no content type). */
export const itemIcon = (a: Pick<Artifact, "kind" | "title">): IconName =>
  a.kind === "file" ? fileIcon(a.title) : (KIND_ICON[a.kind as ArtifactKind] ?? "file");
