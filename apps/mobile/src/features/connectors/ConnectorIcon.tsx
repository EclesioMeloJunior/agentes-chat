import type { ConnectorDef } from "@agenteschat/client";
import { Image } from "expo-image";
import { useMemo, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { appHeaders, lastCookie } from "@/lib/auth";
import { serverUrl } from "@/lib/server";
import { Icon, type IconName } from "@/ui";
import { useColors } from "../shared/hooks";
import { brandOf, iconUri, ownMarkUri, serverIconUri } from "./logic";

const ANDROID = Platform.OS === "android";

/**
 * A service's mark on a tile, as the web draws it: a one-color brand icon tinted in the brand's color (the ink for
 * near-black brands), else a mark in its own colors (the web's `/brands/` files, or the icon a server connected by
 * address gave as `image`, loaded with the session), else a plug on a neutral tile, never initials (two letters read as a
 * word beside the name). `check`: a small check on the corner once it
 * is connected (no tags). On Android the tile's edge is 1 dp in the separator's tone, an outlined card's: a white tile
 * on the light page showed no edge in a hairline of the faintest line.
 */
export function ConnectorIcon({
  def,
  size = 44,
  check = false,
  image,
  bare = false,
}: {
  def: Pick<ConnectorDef, "iconUrl" | "brandColor"> | null;
  /** The service's name, said beside the mark by the caller (the tile itself is hidden from screen readers). */
  label: string;
  size?: number;
  check?: boolean;
  image?: string | null;
  /** The mark alone, no tile around it (a request card's name line): the plug keeps its tile. */
  bare?: boolean;
}) {
  const c = useColors();
  const uri = def ? iconUri(serverUrl(), def.iconUrl) : null;
  const mark = def ? ownMarkUri(serverUrl(), def.iconUrl) : null;
  // Stable per URL, so the image isn't fetched again on every render. The web's own files are public: no session.
  const own = useMemo(() => {
    if (mark) return { uri: mark };
    const at = uri ? null : serverIconUri(serverUrl(), image);
    return at ? { uri: at, headers: appHeaders(lastCookie()) } : null;
  }, [uri, mark, image]);
  // A saved call keeps the icon its server had then, and a newer icon deletes that file: the plug instead.
  const [failed, setFailed] = useState<string | null>(null);
  const tint = (def ? brandOf(def.brandColor) : null) ?? c.ink;
  const radius = Math.round(size * 0.3);
  // No logo: our plug on the sunken tile, as `IconTile` draws a built-in tool.
  const plain = !uri && !(own && own.uri !== failed);
  const tile = plain ? c.sunken : c.raised;
  const loose = bare && !plain;
  // Bare, the logo fills its box (no tile's margin around it).
  const markScale = loose ? 1 : null;
  return (
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: loose ? "transparent" : tile,
          borderColor: loose ? "transparent" : ANDROID ? c.separator : c.line,
        },
      ]}
      accessible={false}
    >
      {uri ? (
        <Image
          source={{ uri }}
          cachePolicy="memory-disk"
          tintColor={tint}
          contentFit="contain"
          style={{ width: Math.round(size * (markScale ?? 0.5)), height: Math.round(size * (markScale ?? 0.5)) }}
        />
      ) : own && own.uri !== failed ? (
        <Image
          source={own}
          cachePolicy="memory-disk"
          onError={() => setFailed(own.uri)}
          contentFit="contain"
          style={{ width: Math.round(size * (markScale ?? 0.58)), height: Math.round(size * (markScale ?? 0.58)) }}
        />
      ) : (
        <Icon name="plug" size={Math.round(size * 0.58)} color={c.muted} />
      )}
      {check ? (
        <View style={[styles.check, { backgroundColor: c.ok, borderColor: c.bg }]}>
          {/* The ring's color for the mark too: white on dark's light green was hard to read. */}
          <Icon name="check" size={12} color={c.bg} />
        </View>
      ) : null}
    </View>
  );
}

/** One of our own icons on the same tile (a built-in tool, a mailbox), where a service would show its mark. */
export function IconTile({ name, size = 20, bare = false }: { name: IconName; size?: number; bare?: boolean }) {
  const c = useColors();
  // Bare: the icon alone, as a request card's name line draws a mark (no tile inside a card).
  if (bare)
    return (
      <View style={[styles.tile, styles.bare, { width: size, height: size }]} accessible={false}>
        <Icon name={name} size={Math.round(size * 0.85)} color={c.muted} />
      </View>
    );
  return (
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.3),
          backgroundColor: c.sunken,
          borderColor: c.line,
        },
      ]}
      accessible={false}
    >
      <Icon name={name} size={Math.round(size * 0.62)} color={c.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center", borderWidth: ANDROID ? 1 : StyleSheet.hairlineWidth },
  bare: { borderWidth: 0 },
  check: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
