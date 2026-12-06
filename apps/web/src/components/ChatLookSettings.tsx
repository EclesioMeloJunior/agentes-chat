import { useSetChatPrefs } from "@agenteschat/client";
import {
  agentListOf,
  CHAT_AGENT_LISTS,
  CHAT_LIST_STYLES,
  CHAT_STYLES,
  CHAT_TEXT_SIZES,
  type ChatAgentList,
  type ChatListStyle,
  type ChatOpenAt,
  type ChatStyle,
  type ChatTextSize,
  type ChatTone,
  chatLookOf,
  DEFAULT_TEXT_SIZE,
  facesShown,
  listStyleOf,
  openAtOf,
  textSizeOf,
} from "@agenteschat/client/lib/chat-look";
import { defaultWallpaperOf, hasWallpaper, resolveWallpaper, wallpaperHueOf } from "@agenteschat/client/lib/wallpaper";
import { isPersonal, modeKey } from "@agenteschat/client/lib/workspace-mode";
import {
  agentGradient,
  Button,
  Card,
  CardHeader,
  MessageLookContext,
  Radio,
  RadioGroup,
  Segmented,
  SettingRow,
  SettingRows,
  Switch,
} from "@agenteschat/ui";

import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ListSample, SAMPLE_AGENT, type SampleLine, SampleMini, SampleRows } from "@/components/ChatSamples";
import { WallpaperThumb } from "@/components/ChatWallpaper";
import { useOrg } from "@/components/org-context";
import { useWallpaperName, WallpaperDialog } from "@/components/WallpaperDialog";
import { useToast } from "@/lib/toast";

/** One choice: its picture over its radio and name, as the cards of a radio group. */
function Choice({
  id,
  value,
  checked,
  title,
  children,
}: {
  id: string;
  value: string;
  checked: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={id} className="ac-option chat-look__card" data-state={checked ? "checked" : "unchecked"}>
      {children}
      <span className="chat-look__foot">
        <Radio value={value} id={id} />
        <span className="ac-option__title">{title}</span>
      </span>
    </label>
  );
}

/**
 * Sua conta › Conversa: how conversations look to me, on every device. Channels and DMs each have their own style (a
 * DM has two speakers, so bubbles say who spoke), Bolhas its Clara or Forte, the size of the words in all of them, and
 * where a conversation opens.
 */
export function ChatLookSettings() {
  const { t } = useTranslation();
  const { org } = useOrg();
  const set = useSetChatPrefs(org.id);
  const toast = useToast();
  const [kind, setKind] = useState<"channels" | "dms">("channels");
  const [choosingWallpaper, setChoosingWallpaper] = useState(false);
  const wallpaperName = useWallpaperName();
  const dm = kind === "dms";
  const prefs = org.chatPrefs;
  // What shows checked is what the conversations use: in a personal workspace, bubbles for channels too (ADR 0159).
  const { style, tone } = chatLookOf(prefs, dm, isPersonal(org));
  const textSize = textSizeOf(prefs);
  const openAt = openAtOf(prefs);
  const listStyle = listStyleOf(prefs);
  const agentList = agentListOf(prefs);
  const save = (patch: Parameters<typeof set.mutate>[0]) =>
    set.mutate(patch, { onError: () => toast.show(t("settings.account.activityFailed")) });
  const mine = agentGradient(dm ? SAMPLE_AGENT.color : "sky")[1];
  // A personal workspace calls its channels group conversations (ADR 0159).
  const toneLabel = dm ? "settings.account.chat.toneDms" : modeKey(org, "settings.account.chat.toneChannels");
  const lookOf = (s: ChatStyle) => ({ style: s, tone, mine, names: !dm, faces: facesShown(s, dm) });
  const talk: SampleLine[] = [
    { who: "me", text: t("settings.account.chat.sample.ask"), time: "14:30" },
    { who: "agent", text: t("settings.account.chat.sample.answer"), time: "14:31" },
    { who: "me", text: t("settings.account.chat.sample.go"), time: "14:32" },
  ];
  const before: SampleLine[] = [
    { who: "me", text: t("settings.account.chat.sample.send"), time: "09:12" },
    { who: "agent", text: t("settings.account.chat.sample.sent"), time: "09:14" },
  ];
  const fresh: SampleLine[] = [
    { who: "agent", text: t("settings.account.chat.sample.new1"), time: "11:02", run: "start" },
    { who: "agent", text: t("settings.account.chat.sample.new2"), time: "11:40", run: "mid" },
    { who: "agent", text: t("settings.account.chat.sample.new3"), time: "13:05", run: "mid" },
    { who: "agent", text: t("settings.account.chat.sample.new4"), time: "13:06", run: "end" },
  ];
  const names: Record<ChatStyle, string> = {
    comfortable: t("settings.account.chat.comfortable"),
    left: t("settings.account.chat.left"),
    bubbles: t("settings.account.chat.bubbles"),
    compact: t("settings.account.chat.compact"),
  };
  const sizes: Record<ChatTextSize, string> = {
    xs: t("settings.account.chat.textXs"),
    sm: t("settings.account.chat.textSm"),
    md: t("settings.account.chat.textMd"),
    lg: t("settings.account.chat.textLg"),
    xl: t("settings.account.chat.textXl"),
  };
  return (
    <Card aria-labelledby="account-chat">
      <CardHeader id="account-chat" title={t("settings.account.chat.title")} />
      <SettingRows>
        <SettingRow title={t("settings.account.chat.fullMessages")} sub={t("settings.account.chat.fullMessagesHelp")}>
          <Switch checked={prefs?.fullMessages === true} onCheckedChange={(on) => save({ fullMessages: on })} />
        </SettingRow>
        <SettingRow
          title={t("settings.account.chat.density")}
          hint={t("settings.account.chat.densityHelp")}
          under={
            <RadioGroup
              className="chat-look__cards chat-look__cards--styles"
              aria-label={t("settings.account.chat.density")}
              value={style}
              onValueChange={(v: ChatStyle) => save(dm ? { dmStyle: v } : { channelStyle: v })}
            >
              {CHAT_STYLES.map((s) => (
                <Choice key={s} id={`chat-look-${s}`} value={s} checked={s === style} title={names[s]}>
                  <MessageLookContext.Provider value={lookOf(s)}>
                    <SampleMini look={s} size={DEFAULT_TEXT_SIZE} faces={facesShown(s, dm)}>
                      <SampleRows lines={talk} />
                    </SampleMini>
                  </MessageLookContext.Provider>
                </Choice>
              ))}
            </RadioGroup>
          }
        >
          <Segmented
            size="sm"
            label={t("settings.account.chat.where")}
            value={kind}
            onValueChange={(v) => setKind(v as "channels" | "dms")}
            options={[
              { value: "channels", label: t(modeKey(org, "settings.account.chat.channels")) },
              { value: "dms", label: t("settings.account.chat.dms") },
            ]}
          />
        </SettingRow>
        {style === "bubbles" && (
          <SettingRow
            title={t(toneLabel)}
            hint={t(dm ? "settings.account.chat.toneDmsHelp" : "settings.account.chat.toneChannelsHelp")}
          >
            <Segmented
              size="sm"
              label={t(toneLabel)}
              value={tone}
              onValueChange={(v) => save(dm ? { dmTone: v as ChatTone } : { channelTone: v as ChatTone })}
              options={[
                { value: "light", label: t("settings.account.chat.toneLight") },
                { value: "strong", label: t("settings.account.chat.toneStrong") },
              ]}
            />
          </SettingRow>
        )}
        {/* Background: the one behind every conversation, mine alone, chosen in a dialog. */}
        <SettingRow
          title={t("settings.account.chat.wallpaper.title")}
          hint={t("settings.account.chat.wallpaper.rowHelp")}
          value={
            <>
              {/* "auto" in the samples' agent's color; none shows no thumbnail (a blank one reads as a checkbox). */}
              {hasWallpaper(defaultWallpaperOf(prefs)) && (
                <WallpaperThumb
                  wallpaper={resolveWallpaper(defaultWallpaperOf(prefs), wallpaperHueOf(SAMPLE_AGENT.color))}
                />
              )}
              <span className="wallpaper-row__name">{wallpaperName(defaultWallpaperOf(prefs), null)}</span>
            </>
          }
        >
          <Button size="sm" onClick={() => setChoosingWallpaper(true)}>
            {t("settings.account.chat.wallpaper.choose")}
          </Button>
        </SettingRow>
        <WallpaperDialog open={choosingWallpaper} onOpenChange={setChoosingWallpaper} />
        <SettingRow
          title={t("settings.account.chat.textSize")}
          hint={t("settings.account.chat.textSizeHelp")}
          under={
            <>
              <Segmented
                size="sm"
                block
                label={t("settings.account.chat.textSize")}
                value={textSize}
                onValueChange={(v) => save({ textSize: v })}
                options={CHAT_TEXT_SIZES.map((s) => ({
                  value: s,
                  // An A in the step's own size; the default also says its name, the others to screen readers only.
                  label: (
                    <>
                      <span className="chat-look__a" data-text-size={s} aria-hidden="true">
                        A
                      </span>
                      {s === DEFAULT_TEXT_SIZE ? sizes[s] : <span className="ac-visually-hidden">{sizes[s]}</span>}
                    </>
                  ),
                  title: sizes[s],
                }))}
              />
              <MessageLookContext.Provider value={lookOf(style)}>
                <SampleMini
                  className="chat-look__mini--real"
                  look={style}
                  size={textSize}
                  faces={facesShown(style, dm)}
                >
                  <SampleRows lines={talk.slice(0, 2)} />
                </SampleMini>
              </MessageLookContext.Provider>
            </>
          }
        />
        <SettingRow
          title={t("settings.account.chat.openAt")}
          under={
            <RadioGroup
              className="chat-look__cards"
              aria-label={t("settings.account.chat.openAt")}
              value={openAt}
              onValueChange={(v: ChatOpenAt) => save({ openAt: v })}
            >
              <MessageLookContext.Provider value={lookOf(style)}>
                <Choice
                  id="chat-look-read"
                  value="read"
                  checked={openAt === "read"}
                  title={t("settings.account.chat.openRead")}
                >
                  <SampleMini
                    className="chat-look__mini--read"
                    look={style}
                    size={DEFAULT_TEXT_SIZE}
                    faces={facesShown(style, dm)}
                  >
                    <SampleRows lines={before.slice(1)} />
                    <div className="channel__unread">{t("channel.unreadDivider")}</div>
                    <SampleRows lines={fresh} />
                  </SampleMini>
                  <span className="chat-look__pill" aria-hidden="true">
                    {t("settings.account.chat.sample.newCount")}
                  </span>
                </Choice>
                <Choice
                  id="chat-look-latest"
                  value="latest"
                  checked={openAt === "latest"}
                  title={t("settings.account.chat.openLatest")}
                >
                  <SampleMini
                    className="chat-look__mini--end"
                    look={style}
                    size={DEFAULT_TEXT_SIZE}
                    faces={facesShown(style, dm)}
                  >
                    <SampleRows lines={fresh} />
                  </SampleMini>
                  <span className="chat-look__composer" aria-hidden="true">
                    {t("channel.composerDm", { name: SAMPLE_AGENT.name })}
                  </span>
                </Choice>
              </MessageLookContext.Provider>
            </RadioGroup>
          }
        />
        {/* The sidebar's list of people and agents: the last message under each name, or one compact line. */}
        <SettingRow
          title={t("settings.account.chat.list")}
          hint={t("settings.account.chat.listHelp")}
          under={
            <RadioGroup
              className="chat-look__cards"
              aria-label={t("settings.account.chat.list")}
              value={listStyle}
              onValueChange={(v: ChatListStyle) => save({ listStyle: v })}
            >
              {CHAT_LIST_STYLES.map((v) => (
                <Choice
                  key={v}
                  id={`chat-list-${v}`}
                  value={v}
                  checked={v === listStyle}
                  title={t(`settings.account.chat.list_${v}`)}
                >
                  <ListSample list={v} />
                </Choice>
              ))}
            </RadioGroup>
          }
        />
        {/* Where the sidebar lists agents. A personal workspace's agents are its list (ADR 0159): nothing to choose. Its
            pictures use the compact rows, so both parts fit: they show where agents go, not how a row looks. */}
        {!isPersonal(org) && (
          <SettingRow
            title={t("settings.account.chat.agents")}
            hint={t("settings.account.chat.agentsHelp")}
            under={
              <RadioGroup
                className="chat-look__cards"
                aria-label={t("settings.account.chat.agents")}
                value={agentList}
                onValueChange={(v: ChatAgentList) => save({ agentList: v })}
              >
                {CHAT_AGENT_LISTS.map((v) => (
                  <Choice
                    key={v}
                    id={`chat-agents-${v}`}
                    value={v}
                    checked={v === agentList}
                    title={t(`settings.account.chat.agents_${v}`)}
                  >
                    <ListSample list="compact" apart={v === "sections"} />
                  </Choice>
                ))}
              </RadioGroup>
            }
          />
        )}
      </SettingRows>
    </Card>
  );
}
