import type { Message } from "@agenteschat/client";
import { textSizeOf } from "@agenteschat/client/lib/chat-look";
import { isReminderMessage, reminderOf, reminderWords } from "@agenteschat/client/lib/routines";
import { appAuthor } from "@agenteschat/client/lib/via";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type NativeSyntheticEvent,
  processColor,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewProps,
} from "react-native";
import { useOrg } from "@/providers/org";
import { SheetBar, Text } from "@/ui";
import { AppMark } from "@/ui/AppMark";
import { SPACE } from "@/ui/rhythm";
import { useSavedWhen } from "../files/actions";
import { Face } from "../shared/Face";
import { useColors, useDirectory } from "../shared/hooks";
import { CHAT_TEXT, CHAT_TEXT_MAX_SCALE, chatCodeOf } from "./logic";
import { rowWordsOf } from "./row-text";
import { quotedPassage, selectableText, selectWordsOf } from "./select-words";

interface WordsViewProps extends ViewProps {
  /** The words, their runs and paragraphs (`selectWordsOf`) and their look, as JSON. */
  content: string;
  /** "Quote" in the system's menu, right after Copy; none when empty. */
  quoteLabel: string;
  onQuote?: (e: NativeSyntheticEvent<{ text: string }>) => void;
  /** The words' height at the view's width, once laid out and whenever it changes. */
  onHeight?: (e: NativeSyntheticEvent<{ height: number }>) => void;
}

/** The system's own text view (`modules/selectable-words`). A build without it shows the words as plain text. */
const WordsView = requireOptionalNativeModule("SelectableWords")
  ? requireNativeView<WordsViewProps>("SelectableWords", "SelectableWordsView")
  : null;

/** The author's face on the line over the words. */
const FACE = 28;
/** Room between a list's mark and its words, as a conversation's numbered list (`MessageText`). */
const MARK_GAP = 7;

/**
 * "Select text" in a message's menu (ADR 0310, addendum of 2026-12-16): the message alone in a sheet, who wrote it and
 * when over its words as they read (bold, lists, code), which the system selects as anywhere else: a hold on a word
 * starts, the handles move. Its own menu over the passage keeps Copy, Look Up, Translate and Share, with "Quote" right
 * after Copy: the sheet closes and the passage goes into the field as a quote (`onQuote`, `useChatSend`'s `quoteText`).
 * Without `onQuote` (a conversation I can't write in) the menu has no Quote.
 */
export function SelectTextSheet({
  message,
  onQuote,
  onClose,
}: {
  message: Message;
  onQuote: ((passage: string) => void) | undefined;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const dir = useDirectory();
  const savedWhen = useSavedWhen();
  const app = message.author.type === "app" ? appAuthor(message.meta) : null;
  const name = app?.name ?? (dir.nameOf(message.author) || t("mobile.chat.someone"));
  // The words its row shows (`rowWordsOf`), a reminder's without the mentions it opens with.
  const body = useMemo(() => {
    const words = rowWordsOf(message, t, i18n.language, false).body;
    return isReminderMessage(message.meta) && reminderOf(message.meta) && words ? reminderWords(words) : words;
  }, [message, t, i18n.language]);
  return (
    <>
      <SheetBar inset title={t("channel.selectText")} onClose={onClose} />
      <View style={styles.author}>
        {app ? (
          <AppMark color={app.color} name={app.name} size={FACE} />
        ) : (
          <Face who={message.author} size={FACE} live={false} />
        )}
        <View style={styles.who}>
          <Text variant="cardTitle">{name}</Text>
          <Text variant="footnote" tone="faint">
            {savedWhen(message.createdAt)}
          </Text>
        </View>
      </View>
      <View style={styles.words}>
        <Words body={body} onQuote={onQuote} />
      </View>
    </>
  );
}

/** A color as the native view reads it: one ARGB number. */
const argb = (color: string) => {
  const value = processColor(color);
  return typeof value === "number" ? value : 0;
};

/**
 * The words in the system's text view, at the conversation's size (the person's Tamanho do texto, grown with the
 * system's text size up to `CHAT_TEXT_MAX_SCALE`), as tall as they are: the view says its height once it has a width.
 */
function Words({ body, onQuote }: { body: string; onQuote: ((passage: string) => void) | undefined }) {
  const c = useColors();
  const { t } = useTranslation();
  const { org } = useOrg();
  const { fontScale } = useWindowDimensions();
  const sized = CHAT_TEXT[textSizeOf(org?.chatPrefs)];
  const [height, setHeight] = useState(0);
  const content = useMemo(() => {
    const k = Math.min(fontScale, CHAT_TEXT_MAX_SCALE);
    const code = chatCodeOf(sized);
    return JSON.stringify({
      ...selectWordsOf(body),
      look: {
        size: sized.fontSize * k,
        line: sized.lineHeight * k,
        // A heading as a conversation's (`MessageText`): two points over the words, on their line and one more.
        headingSize: (sized.fontSize + 2) * k,
        headingLine: (sized.lineHeight + 1) * k,
        codeSize: code.fontSize * k,
        codeLine: code.lineHeight * k,
        markerGap: MARK_GAP,
        ink: argb(c.ink),
        ink2: argb(c.ink2),
        muted: argb(c.muted),
        faint: argb(c.faint),
        plate: argb(c.plate),
      },
    });
  }, [body, sized, fontScale, c]);
  if (!WordsView)
    return (
      <Text variant="body" tone="ink2" selectable style={sized} maxFontSizeMultiplier={CHAT_TEXT_MAX_SCALE}>
        {selectableText(body)}
      </Text>
    );
  return (
    <WordsView
      content={content}
      quoteLabel={onQuote ? t("contextMenu.quote") : ""}
      onQuote={(e) => {
        const passage = quotedPassage(e.nativeEvent.text);
        if (passage) onQuote?.(passage);
      }}
      onHeight={(e) => setHeight(e.nativeEvent.height)}
      style={{ height }}
    />
  );
}

const styles = StyleSheet.create({
  author: { flexDirection: "row", alignItems: "center", gap: SPACE[3], marginTop: SPACE[4] },
  who: { flexShrink: 1 },
  words: { marginTop: SPACE[4] },
});
