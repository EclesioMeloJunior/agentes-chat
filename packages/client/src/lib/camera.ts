import { cameraSceneMeta } from "@agenteschat/ui/camera/catalog";
import type { TFunction } from "i18next";

/** A camera room's name in the reader's language (unknown ids read as the first room's). */
export function cameraSceneName(t: TFunction, id: string | null | undefined): string {
  const known = cameraSceneMeta(id)?.id ?? "office";
  return t(`agentPage.camera.scenes.${known}` as "agentPage.camera.scenes.office");
}
