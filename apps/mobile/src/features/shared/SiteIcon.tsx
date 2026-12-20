import { siteDomain, siteIconPath } from "@agenteschat/adapters/site-domain";
import { useSiteIconRetry } from "@agenteschat/client/lib/site-icons";
import { siteName } from "@agenteschat/client/lib/sites";
import { Image as SiteImage } from "expo-image";
import type { ReactNode } from "react";
import { Text as RNText, StyleSheet, View } from "react-native";
import { serverUrl } from "@/lib/server";
import { useColors } from "./hooks";

/** A site's paper and letter, the same in both themes (the web's `--site-paper`, `--site-ink`). */
export const SITE_PAPER = "#ffffff";
const SITE_INK = "#111111";

/**
 * A site's icon, as the server keeps it (ADR 0278 §9; the web's `SiteIcon`): asked by its registrable domain, never from
 * the site. While it loads, the empty tile; with none, the site's first letter, or `fallback` (a globe where one stood),
 * asking again a little later in case the server was still fetching it. One `size`-point box whatever it shows, so the
 * line never shifts: the picture alone, with no paper or ring (a white plate under a favicon read as a box), the letter
 * on the site's paper. `tile`: it leads a list row among other rows' tiles, so the picture keeps its paper too (the
 * web's vault sets it on its own tile). Decorative: the words beside name it.
 */
export function SiteIcon({
  host,
  size = 18,
  fallback,
  tile = false,
}: {
  host: string;
  size?: number;
  fallback?: ReactNode;
  tile?: boolean;
}) {
  const c = useColors();
  const domain = siteDomain(host.replace(/:\d+$/, ""));
  const { waiting, missed } = useSiteIconRetry(domain);
  if (fallback && (!domain || waiting)) return fallback;
  const uri = domain && !waiting ? `${serverUrl()}${siteIconPath(domain)}` : null;
  const paper = tile || !uri;
  const inner = Math.round(size * (paper ? 0.78 : 0.9));
  return (
    <View
      style={[
        styles.siteIcon,
        { width: size, height: size },
        paper ? [styles.paper, { borderRadius: Math.round(size * 0.28), borderColor: c.line2 }] : null,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {uri ? (
        <SiteImage
          source={{ uri }}
          cachePolicy="memory-disk"
          style={{ width: inner, height: inner, borderRadius: paper ? 0 : 2 }}
          contentFit="contain"
          onError={missed}
        />
      ) : (
        <RNText style={[styles.siteLetter, { fontSize: Math.round(size * 0.55) }]} allowFontScaling={false}>
          {siteName(host).charAt(0)}
        </RNText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  siteIcon: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  paper: { borderWidth: StyleSheet.hairlineWidth, backgroundColor: SITE_PAPER },
  siteLetter: { color: SITE_INK, fontWeight: "700", textTransform: "uppercase" },
});
