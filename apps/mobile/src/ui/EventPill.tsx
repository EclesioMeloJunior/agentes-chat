import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { ACT_TEXT_MIN } from "./ActLine";
import { haptics } from "./haptics";
import { Icon, type IconName } from "./Icon";
import { LineIcon } from "./LineIcon";
import { PRESS_DELAY } from "./PressScale";
import { withAlpha } from "./palette";
import { TOUCH } from "./rhythm";
import { Text, textLineOf } from "./Text";
import { useFontScale } from "./text-scale";
import { useTheme } from "./theme";
import { CHROME_MAX_SCALE } from "./type-scale";

/**
 * The sentence is the `small` variant (15/20): a hair under the messages' words (17), so the event reads as the
 * conversation's, not a voice, and it grows with the person's text size as they do. Its line, for the time beside it.
 */
const WORDS_LINE = 20;
/** Under the sentence (it took more than a line, or the phone is too narrow): the actions are words on its column. */
const UnderContext = createContext(false);
const MARK = 14;
/** The corner of the plate an opened text sits on. */
const RADIUS = 10;
/** Above and below the sentence. */
const MAIN_Y = 6;
/** An action's height beside the sentence and under it, each grown to a finger's 44. */
const ACTION_H = 30;
const ACTION_UNDER_H = 28;
/** Half the 16 between two words under the sentence: each word's target reaches that far to its sides. */
const UNDER_SLOP_X = 8;

export interface EventPillProps {
  /** The event's mark, quiet: an icon's name (drawn faint), or a node of its own (a pixel mark, on the capitals). */
  mark: IconName | ReactNode;
  /** The mark's color when it is an icon (faint by default; a decided request's check in green). */
  markColor?: string;
  /** One sentence: what happened ("You stopped Ada", "Routine «Sentry» delivered a report"). It wraps. */
  children: ReactNode;
  /** When it happened, after the sentence ("14:16", "4 nov"). */
  time?: string;
  /** Its `EventPillAction`s (a list or a fragment; empty ones left out): words after the sentence, set apart by space. */
  actions?: ReactNode;
  /** Under the line: the opened text (`EventPillText`), a reason's field. */
  below?: ReactNode;
  /** A request still waiting for someone: its sentence in ink (the breathing mark and a `primary` action say the rest). */
  waiting?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The one automatic line of a conversation (an agent stopped, a follow-up set, a routine's report, a decided request),
 * as the web's: centred, no frame and no hairlines, the sentence, its time and what can be done about it as words.
 * Never a voice, never a card. What opens text is an action like the others, with a chevron that turns.
 */
export function EventPill({ mark, markColor, children, time, actions, below, waiting = false, style }: EventPillProps) {
  const { colors: c } = useTheme();
  const line = textLineOf("small", useFontScale()).height;
  const list = actionsOf(actions);
  const pill = useRef<ViewInstance>(null);
  const main = useRef<ViewInstance>(null);
  const acts = useRef<ViewInstance>(null);
  // The actions go on a row of their own under the sentence when, beside it, they would leave it less than a sliver
  // of room (two actions on a phone), or when the sentence takes more than a line there: a tall column with one word
  // in it reads as a table. Once under, they stay (with the room they leave, the sentence might fit one line again).
  const [under, setUnder] = useState(false);
  const stacked = list.length > 0 && under;
  // Measured as the pill is laid out, before it is drawn (the layout is read in step with the commit), so it never
  // shows beside and then jumps under. A width learnt later (the phone turned) renders it again and measures anew.
  const [, setRoom] = useState(0);
  useLayoutEffect(() => {
    if (under || list.length === 0) return;
    const room = pill.current?.offsetWidth ?? 0;
    const beside = acts.current?.offsetWidth ?? 0;
    if (room <= 0 || beside <= 0) return;
    const wraps = (main.current?.offsetHeight ?? 0) - 2 * MAIN_Y > line * 1.5;
    if (wraps || room - beside < ACT_TEXT_MIN) setUnder(true);
  });
  const markNode =
    typeof mark === "string" ? (
      <LineIcon name={mark as IconName} size={MARK} color={markColor ?? c.faint} variant="small" />
    ) : (
      <LineIcon size={MARK} variant="small" mark>
        {mark}
      </LineIcon>
    );
  return (
    <View
      ref={pill}
      style={[styles.pill, style]}
      onLayout={stacked ? undefined : (e: LayoutChangeEvent) => setRoom(Math.round(e.nativeEvent.layout.width))}
    >
      <View style={[styles.frame, stacked ? styles.frameStacked : null]}>
        <View ref={main} style={[styles.main, stacked ? null : styles.mainBeside]}>
          {markNode}
          <Text variant="small" tone={waiting ? "ink" : "ink2"} style={styles.words}>
            {children}
          </Text>
          {time ? (
            <Text variant="caption" tone="faint" maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.time}>
              {time}
            </Text>
          ) : null}
        </View>
        {list.length > 0 ? (
          <View style={stacked ? styles.under : styles.beside}>
            <View
              ref={acts}
              // Under the sentence, more actions than a phone's width (a request's four answers) wrap to a new line.
              style={[styles.actions, stacked ? styles.actionsWrap : null]}
            >
              {list.map((action, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the actions in order
                <View key={i} style={stacked ? styles.slotUnder : styles.slot}>
                  <UnderContext.Provider value={stacked}>{action}</UnderContext.Provider>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
      {below}
    </View>
  );
}

/** The actions one by one: a fragment's own children, never the fragment as one. */
function actionsOf(actions: ReactNode): ReactNode[] {
  return Children.toArray(actions).flatMap((a) =>
    isValidElement<{ children?: ReactNode }>(a) && a.type === Fragment ? actionsOf(a.props.children) : [a],
  );
}

export interface EventPillActionProps {
  label: string;
  onPress: () => void;
  /** Before the label ("play" on Continue). */
  lead?: IconName;
  disabled?: boolean;
  /** Working on it: a spinner in the lead's place, and it can't be pressed again meanwhile. */
  loading?: boolean;
  /** It opens text under the pill ("Show", "See details"): a chevron after the label, turned while open. */
  expanded?: boolean;
  /**
   * What a request waiting for the viewer asks for ("Connect", "Continue now"): a soft attention tint behind the label
   * in ink, no border.
   */
  primary?: boolean;
  accessibilityHint?: string;
}

/** One action of an `EventPill` ("Continue", "Add a reason", "Cancel", "Show"): its words, apart from the next by space. */
export function EventPillAction({
  label,
  onPress,
  lead,
  disabled = false,
  loading = false,
  expanded,
  primary = false,
  accessibilityHint,
}: EventPillActionProps) {
  const { colors: c } = useTheme();
  const under = useContext(UnderContext);
  const opens = expanded !== undefined;
  // The attention color at 10%, 18% while pressed: the web's `--attention` mixed into nothing.
  const tint = (pressed: boolean) => withAlpha(c.amber, pressed ? 0.18 : 0.1);
  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      // As the kit's other presses: a finger that only starts scrolling the conversation never lights it.
      unstable_pressDelay={PRESS_DELAY}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || loading, busy: loading, expanded: opens ? expanded : undefined }}
      // 30 tall beside the sentence (28 under it): the slop gives a finger its 44, and a word under the sentence
      // reaches into half the room between it and the next.
      hitSlop={under ? UNDER_SLOP : BESIDE_SLOP}
      style={({ pressed }) => [
        styles.action,
        // Under the sentence a word on its column; the primary keeps its tint, as a small plate.
        under ? (primary ? styles.actionUnderPrimary : styles.actionUnder) : null,
        primary ? { backgroundColor: tint(pressed) } : pressed ? { backgroundColor: c.plate } : null,
        disabled || loading ? styles.dim : null,
      ]}
    >
      {/* Each glyph in a box of the word's line, so it stays on the word's middle when the action sits on top. */}
      {loading ? (
        <View style={styles.onLine}>
          <ActivityIndicator size="small" color={primary ? c.ink : c.ink2} style={styles.spinner} />
        </View>
      ) : lead ? (
        <View style={styles.onLine}>
          <Icon name={lead} size={12} color={primary ? c.ink : c.ink2} />
        </View>
      ) : null}
      <Text variant="label" tone={primary ? "ink" : "ink2"} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_SCALE}>
        {label}
      </Text>
      {opens ? (
        <View style={[styles.onLine, expanded ? styles.turned : undefined]}>
          <Icon name="right" size={12} color={c.faint} />
        </View>
      ) : null}
    </Pressable>
  );
}

const BESIDE_SLOP = { top: (TOUCH - ACTION_H) / 2, bottom: (TOUCH - ACTION_H) / 2 };
const UNDER_SLOP = {
  top: (TOUCH - ACTION_UNDER_H) / 2,
  bottom: (TOUCH - ACTION_UNDER_H) / 2,
  left: UNDER_SLOP_X,
  right: UNDER_SLOP_X,
};

/** The text an `EventPill` opens, under its line: on a plate a step off the conversation (no bar at its left edge). */
export function EventPillText({ children }: { children: ReactNode }) {
  const { colors: c } = useTheme();
  return <View style={[styles.text, { backgroundColor: c.plate }]}>{children}</View>;
}

const styles = StyleSheet.create({
  pill: { alignSelf: "stretch", alignItems: "center", gap: 4 },
  frame: { flexDirection: "row", alignItems: "stretch", maxWidth: "100%", minHeight: 32 },
  frameStacked: { flexDirection: "column", alignItems: "center" },
  // The mark and the time on the sentence's first line when it wraps.
  main: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: MAIN_Y,
    // The same room on both sides, as the web's pill.
    paddingHorizontal: 12,
  },
  mainBeside: { flexShrink: 1, minWidth: 0 },
  words: { flexShrink: 1, minWidth: 0, textAlign: "center" },
  time: { lineHeight: WORDS_LINE, fontVariant: ["tabular-nums"] },
  beside: { flexShrink: 0, flexDirection: "row" },
  // Under the sentence: centred under it, as the sentence is.
  under: { alignItems: "center", paddingBottom: 1, marginTop: -2 },
  actions: { flexDirection: "row", alignItems: "stretch", minHeight: ACTION_H },
  actionsWrap: { flexWrap: "wrap", justifyContent: "center" },
  slot: { flexDirection: "row", alignItems: "stretch", minHeight: ACTION_H },
  action: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12 },
  // A word under the sentence: no plate of its own but the press, 16 between two.
  actionUnder: { paddingHorizontal: 0, minHeight: ACTION_UNDER_H, borderRadius: 6 },
  slotUnder: { flexDirection: "row", marginHorizontal: UNDER_SLOP_X },
  actionUnderPrimary: { paddingHorizontal: 10, minHeight: ACTION_UNDER_H, borderRadius: 8 },
  onLine: { height: 18, justifyContent: "center" },
  spinner: { transform: [{ scale: 0.7 }] },
  dim: { opacity: 0.6 },
  turned: { transform: [{ rotate: "90deg" }] },
  // A plate under the line: the plates' room and the scale's item corner.
  text: { alignSelf: "stretch", paddingHorizontal: 12, paddingVertical: 10, borderRadius: RADIUS },
});
