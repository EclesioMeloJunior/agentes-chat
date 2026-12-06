import type { Message } from "@agenteschat/client";
import { listedText } from "@agenteschat/client/lib/voice";
import { plainLines } from "@agenteschat/ui/markdown";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions } from "react-native";
import { Button } from "@/ui";
import { SheetTitle } from "../shared/PromptForm";
import { Tile } from "../shared/parts";
import { TextArea } from "../shared/TextArea";

/**
 * "Selecionar texto" on a message: its words as they read, to select with the system's handles (no keyboard, nothing
 * typed changes them), and "Citar" puts the selected passage in the conversation's field as a quote.
 */
export function SelectTextSheet({ message, onQuote }: { message: Message; onQuote: (text: string) => void }) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const text = useMemo(() => {
    const words = listedText(message.body, message.meta);
    return plainLines(words).join("\n") || words.trim();
  }, [message.body, message.meta]);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const rangeRef = useRef(range);
  const picked = text.slice(range.start, range.end).trim();
  return (
    <>
      <SheetTitle leading={<Tile icon="quote" />} title={t("channel.selectText")} />
      <TextArea
        value={text}
        // Read only, but selectable on both platforms: a field with no keyboard whose words always come back.
        onChangeText={() => {}}
        showSoftInputOnFocus={false}
        autoFocus
        maxHeight={Math.round(height * 0.45)}
        onSelectionChange={(e) => {
          const { start, end } = e.nativeEvent.selection;
          if (start === rangeRef.current.start && end === rangeRef.current.end) return;
          rangeRef.current = { start, end };
          setRange({ start, end });
        }}
      />
      <Button
        variant="primary"
        wide
        icon="quote"
        label={t("contextMenu.quote")}
        disabled={!picked}
        onPress={() => onQuote(picked)}
      />
    </>
  );
}
