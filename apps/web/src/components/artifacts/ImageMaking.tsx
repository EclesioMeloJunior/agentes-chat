import type { AgentColor } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { ImageSky } from "@/components/Sky";

/**
 * Where a picture an agent is making will show, while it makes it (`makingImage`): the box of a lone picture in a
 * reply, the picture forming out of the agent's sky (`ImageSky`), with "Criando a imagem…" (the reply's face, at work
 * in its aura, is its only sign: ADR 0084 §26), until the reply takes its place with the picture. Its image tool says
 * nothing until it is done, so there is no progress to show, only that it is on its way.
 */
export function ImageMaking({ color }: { color: AgentColor }) {
  const { t } = useTranslation();
  return (
    <div className="artifact-cards">
      <div className="image-making" role="status">
        <ImageSky color={color} />
        <span className="image-making__label">{t("files.imageMaking")}</span>
      </div>
    </div>
  );
}
