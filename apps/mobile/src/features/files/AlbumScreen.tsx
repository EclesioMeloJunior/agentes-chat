import { type ArtifactDetail, type Message, useCachedMessages, useMessages } from "@agenteschat/client";
import { pictureRatio } from "@agenteschat/client/lib/files";
import { Image } from "expo-image";
import { useHeaderHeight } from "expo-router/react-navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, type ListRenderItemInfo, Platform, Text as RNText, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CHROME_MAX_SCALE, Glass, Icon, PictureEdge, PressScale, SCREEN_X } from "@/ui";
import { EdgeBlur } from "@/ui/EdgeBlur";
import { NavBarScrim, router, useScrolledBar } from "@/ui/navigation";
import { useContentWidth, usePane, useReadableSide } from "@/ui/pane";
import { SPACE } from "@/ui/rhythm";
import { ThemeSchemeOverride } from "@/ui/theme";
import { requestComposerReply } from "../chat/composer-request";
import { lightboxKey, MediaFrom, openMedia, useMediaFrom } from "../lightbox/open";
import { useLightboxTile } from "../lightbox/store";
import { chatHref } from "../links/logic";
import { useColors, useOrgId } from "../shared/hooks";
import { PushedHeader } from "../shared/parts";
import { useSaveAll } from "./actions";
import { keptAlbumMessage } from "./album-messages";
import { FileHold } from "./FileHold";
import {
  type AlbumFrom,
  albumCounts,
  albumEdge,
  albumItemHeight,
  albumOffsets,
  decodeFileList,
  decodeRatios,
  type FileRef,
  linkedRef,
  messagePicture,
  videoClock,
} from "./logic";
import { pictureFade, useArtifacts, useRemoteFile, useTilePicture } from "./source";
import { useStill } from "./VideoPlayer";

/** The items' corners: the system's card radius on each platform. */
const RADIUS = Platform.OS === "ios" ? 14 : 12;
/** Between two items, and above the first. */
const GAP = SPACE[2];
/** Items drawn ahead of the one in sight, each way (screens of the list). */
const WINDOW = 5;

interface Item {
  ref: FileRef;
  index: number;
  height: number;
  video: boolean;
}

/**
 * A message's pictures and videos on a screen of their own, one under the other at their own shapes, as a chat app
 * lists an album (WhatsApp's): opened at the one tapped in the conversation's mosaic, each opening the lightbox among
 * them. Only them: the message's words stay in the conversation (the lightbox still shows them under a picture). Its
 * bar is the system's, with words alone for its title (how many pictures and videos) and, on iOS, a soft edge under it
 * (`albumEdge`); ⋯ saves them all to Photos and answers the message. Holding one offers the file's own choices
 * (`FileHold`).
 */
export function AlbumScreen({
  files,
  ratios: rawRatios,
  at: rawAt,
  from,
}: {
  files: string | undefined;
  ratios: string | undefined;
  at: string | undefined;
  from: AlbumFrom | null;
}) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const side = useReadableSide();
  const width = useContentWidth() - 2 * (side + SCREEN_X);
  const pane = usePane();
  const onScroll = useScrolledBar(pane === null);
  const bar = useHeaderHeight();
  const linked = useMemo(() => decodeFileList(files), [files]);
  const ratios = useMemo(() => decodeRatios(rawRatios, linked.length), [rawRatios, linked.length]);
  const queries = useArtifacts(
    orgId,
    linked.map((f) => ({ id: f.id, ...(f.version ? { version: f.version } : {}) })),
  );
  const details = queries.map((q) => q.data);
  // The list changes only when a file's details come (or name another version), not on every draw.
  const detailKey = details.map((d) => (d ? `${d.id}@${d.shownVersion}` : "")).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `detailKey` says when `details` changed
  const media = useMemo(() => linked.map((f, i) => linkedRef(f, details[i])), [linked, detailKey]);
  const items = useMemo<Item[]>(
    () =>
      media.map((ref, index) => {
        const detail = ref.detail;
        const ratio = ratios[index] ?? pictureRatio(detail?.content.kind === "file" ? detail.content : null);
        return { ref, index, height: albumItemHeight(width, ratio), video: linked[index]?.view === "video" };
      }),
    [media, ratios, width, linked],
  );
  const offsets = useMemo(
    () =>
      albumOffsets(
        items.map((i) => i.height),
        GAP,
      ),
    [items],
  );
  const message = useAlbumMessage(orgId, from);
  const title = useAlbumTitle(linked);
  // The list runs under the clear bar on iOS: a soft edge of our own under it, from the top down to the first item at
  // rest. In a pane the bar stands above the list in its color, and Android's is opaque.
  const edge = Platform.OS === "ios" && pane === null ? albumEdge(bar, insets.top, GAP) : null;
  // The lightbox its tiles open knows the message: its words, Reply, and the way back to its conversation.
  const mediaFrom = useMemo(
    () => (message && !message.local ? { message, back: () => router.back() } : null),
    [message],
  );
  const saveAll = useSaveAll();

  // The one tapped first in sight, a gap under the bar, once the list is laid out (its own first scroll,
  // `initialScrollIndex`, doesn't know the bar over it). Until a finger moves the list it is placed again whenever the
  // items above it change height: their shapes can come after the list, opened from a link.
  const list = useRef<FlatList<Item>>(null);
  const at = Math.min(Math.max(Number(rawAt) || 0, 0), Math.max(items.length - 1, 0));
  const laidOut = useRef(false);
  const held = useRef(at > 0);
  const place = useCallback(() => {
    if (!held.current || !laidOut.current) return;
    // Under the bar on iOS (the list runs under its glass), below it on Android: a gap past it either way.
    const under = Platform.OS === "ios" ? bar : 0;
    const top = GAP + (offsets[at]?.offset ?? 0);
    list.current?.scrollToOffset({ offset: Math.max(-under, top - under - GAP), animated: false });
  }, [bar, offsets, at]);
  useEffect(place, [place]);
  const onContentSize = () => {
    laidOut.current = true;
    place();
  };

  const getItemLayout = useCallback(
    (_: ArrayLike<Item> | null | undefined, index: number) => {
      const frame = offsets[index] ?? { offset: 0, length: 0 };
      return { index, length: frame.length + GAP, offset: GAP + frame.offset };
    },
    [offsets],
  );
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Item>) => (
      <AlbumItem item={item} width={width} siblings={media} count={media.length} />
    ),
    [width, media],
  );

  const reply =
    message && !message.local
      ? {
          icon: "replyTo" as const,
          sf: "arrowshape.turn.up.left" as const,
          label: t("channel.reply"),
          onPress: () => {
            requestComposerReply(message);
            router.back();
          },
        }
      : null;
  const thread =
    message && !message.local && !message.threadId
      ? {
          icon: "reply" as const,
          sf: "bubble.left.and.bubble.right" as const,
          label: t("mobile.chat.replyInThread"),
          onPress: () => router.push(chatHref(message.channelId, message.id)),
        }
      : null;
  const menu = [
    {
      icon: "photos" as const,
      sf: "photo.on.rectangle" as const,
      label: t("mobile.files.album.saveAll", { count: media.length }),
      disabled: saveAll.busy,
      onPress: () => void saveAll.save(media),
      section: "keep",
    },
    ...(reply ? [{ ...reply, section: "answer" }] : []),
    ...(thread ? [{ ...thread, section: "answer" }] : []),
  ];

  return (
    <MediaFrom.Provider value={mediaFrom}>
      <PushedHeader
        title={title}
        solid={false}
        actions={[
          {
            icon: "more",
            sf: "ellipsis",
            label: t("mobile.files.more"),
            onPress: () => {},
            menu,
          },
        ]}
      />
      <FlatList
        ref={list}
        data={items}
        keyExtractor={itemKey}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        initialScrollIndex={at}
        initialNumToRender={3}
        windowSize={WINDOW}
        onContentSizeChange={onContentSize}
        // A finger on the list: it stays where the person takes it.
        onScrollBeginDrag={() => {
          held.current = false;
        }}
        contentInsetAdjustmentBehavior="automatic"
        style={[styles.screen, { backgroundColor: c.bg }]}
        contentContainerStyle={{
          paddingTop: GAP,
          paddingHorizontal: side + SCREEN_X,
          paddingBottom: insets.bottom + SPACE[6],
        }}
        {...(onScroll ? { onScroll, scrollEventThrottle: 16 } : {})}
      />
      {edge ? <EdgeBlur edge="top" color={c.bg} hold={edge.hold} style={{ top: 0, height: edge.band }} /> : null}
      <NavBarScrim color={c.bg} />
    </MediaFrom.Provider>
  );
}

const itemKey = (item: Item) => lightboxKey(item.ref);

/**
 * The message the album came from, as the conversation holds it: its cached pages, the copy the album was opened with
 * (an older page the conversation read itself), else its channel's latest page.
 */
function useAlbumMessage(orgId: string, from: AlbumFrom | null): Message | null {
  const ids = useMemo(() => (from ? [from.messageId] : []), [from]);
  const [cached] = useCachedMessages(orgId, from?.channelId ?? "", from?.threadId, ids);
  const kept = from ? keptAlbumMessage(from.messageId) : undefined;
  const latest = useMessages(orgId, from?.channelId ?? "", Boolean(from) && !cached && !kept);
  if (!from) return null;
  return cached ?? kept ?? latest.data?.find((m) => m.id === from.messageId) ?? null;
}

/**
 * The bar's title: what the screen holds ("9 photos", "2 videos", "9 photos, 2 videos"), from the link alone, so it is
 * there as the screen opens; who sent them and when are on the lightbox's bar, over each one.
 */
function useAlbumTitle(linked: readonly { view?: "image" | "video" }[]) {
  const { t } = useTranslation();
  const { photos, videos } = albumCounts(linked.map((f) => f.view));
  const photoWords = t("mobile.files.album.photos", { count: photos });
  const videoWords = t("mobile.files.album.videos", { count: videos });
  if (videos === 0) return photoWords;
  if (photos === 0) return videoWords;
  return t("mobile.files.album.both", { photos: photoWords, videos: videoWords });
}

/**
 * One picture or video at its shape: the tile the lightbox grows out of and lands back in, its small copy first (the
 * one the conversation drew); a video's still with its play mark and length.
 */
const AlbumItem = memo(function AlbumItem({
  item,
  width,
  siblings,
  count,
}: {
  item: Item;
  width: number;
  siblings: readonly FileRef[];
  count: number;
}) {
  const { t } = useTranslation();
  const { ref, height, video, index } = item;
  const from = useMediaFrom();
  const open = () => openMedia(ref, siblings, from);
  const label = t(video ? "mobile.files.album.videoOf" : "mobile.files.imageOf", { index: index + 1, count });
  const file = { ...ref, title: ref.detail?.title ?? ref.title ?? "" };
  const detail = ref.detail as ArtifactDetail | undefined;
  return (
    <View style={styles.gap}>
      <FileHold file={file} detail={detail} onOpen={open}>
        {(onHold) => (
          <PressScale
            haptic={false}
            onPress={open}
            onLongPress={onHold}
            accessibilityRole="imagebutton"
            accessibilityLabel={label}
            accessibilityHint={t("mobile.files.openImage")}
            style={[styles.item, { width, height }]}
          >
            {video ? <VideoFace item={item} width={width} /> : <PictureFace item={item} width={width} />}
          </PressScale>
        )}
      </FileHold>
    </View>
  );
});

function PictureFace({ item, width }: { item: Item; width: number }) {
  const orgId = useOrgId();
  const c = useColors();
  const { ref, height } = item;
  const tile = messagePicture(ref);
  const picture = useTilePicture(orgId, tile.id, tile.version, { points: Math.max(width, height), small: tile.small });
  const { key, source, failed } = picture;
  const [drawn, setDrawn] = useState<number | null>(null);
  const tileRef = useLightboxTile(lightboxKey(ref), {
    image: source && !failed ? source : null,
    aspect: drawn ?? (height > 0 ? width / height : null),
    radius: RADIUS,
    contain: false,
  });
  return (
    <Animated.View ref={tileRef} collapsable={false} style={[StyleSheet.absoluteFill, { backgroundColor: c.sunken }]}>
      {source && !failed ? (
        <Image
          source={source}
          recyclingKey={key}
          cachePolicy="memory-disk"
          contentFit="cover"
          transition={pictureFade(key)}
          onLoad={(e) => {
            picture.drawn();
            if (e.source.width > 0 && e.source.height > 0) setDrawn(e.source.width / e.source.height);
          }}
          onError={picture.onError}
          accessible={false}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {failed ? (
        <View style={styles.center}>
          <Icon name="image" size={22} color={c.faint} />
        </View>
      ) : null}
      <PictureEdge radius={RADIUS} />
    </Animated.View>
  );
}

function VideoFace({ item }: { item: Item; width: number }) {
  const orgId = useOrgId();
  const c = useColors();
  const { ref } = item;
  const link = useRemoteFile(orgId, ref.detail ? ref.id : null, ref.version, { once: true });
  const key = lightboxKey(ref);
  const still = useStill(key, link.data ?? null);
  const [failedFrame, setFailedFrame] = useState<string>();
  const frame = failedFrame === key ? null : still?.frame;
  const tileRef = useLightboxTile(key, {
    image: frame ?? null,
    aspect: pictureRatio(frame) ?? null,
    radius: RADIUS,
    contain: false,
    video: link.data ? { ...link.data, readAt: link.dataUpdatedAt } : null,
  });
  return (
    <Animated.View ref={tileRef} collapsable={false} style={[StyleSheet.absoluteFill, { backgroundColor: c.sunken }]}>
      {frame ? (
        <Image
          source={frame}
          contentFit="cover"
          transition={0}
          accessible={false}
          onError={() => setFailedFrame(key)}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <PictureEdge radius={RADIUS} />
      <View style={styles.center} pointerEvents="none">
        <PlayMark />
      </View>
      {still?.duration ? <Length seconds={still.duration} /> : null}
    </Animated.View>
  );
}

/** A video's play mark over its still: the glass of the viewer's buttons, dark over any picture. */
function PlayMark() {
  return (
    <ThemeSchemeOverride scheme="dark">
      <Glass liquid interactive={false} style={styles.play}>
        <View style={styles.playIn}>
          <Icon name="play" size={24} color="#fff" />
        </View>
      </Glass>
    </ThemeSchemeOverride>
  );
}

/** A video's length in its corner, as the conversation's tile says it. */
function Length({ seconds }: { seconds: number }) {
  return (
    <View style={styles.length} pointerEvents="none">
      <Icon name="play" size={10} color="#fff" />
      <RNText maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.lengthText}>
        {videoClock(seconds)}
      </RNText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  gap: { paddingBottom: GAP },
  item: { borderRadius: RADIUS, overflow: "hidden" },
  center: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  play: { width: 56, height: 56, borderRadius: 28 },
  playIn: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.18)" },
  length: {
    position: "absolute",
    left: 10,
    bottom: 10,
    minHeight: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE[1],
    paddingHorizontal: SPACE[2],
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  lengthText: { color: "#fff", fontSize: 13, lineHeight: 18, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
