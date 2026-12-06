import { useMe } from "@agenteschat/client";
import { isPersonal } from "@agenteschat/client/lib/workspace-mode";
import { type ReactNode, useContext } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useOrg } from "@/providers/org";
import { type HeaderAction, haptics, PersonAvatar } from "@/ui";
import { InSectionSheet } from "@/ui/inSectionSheet";
import { router } from "@/ui/navigation";
import { usePane } from "@/ui/pane";
import { rippleOf } from "@/ui/ripple";
import { playYouSky } from "../you-sky/opener";
import { useColors, useDirectory, useMeId } from "./hooks";
import { OrgAvatar } from "./OrgAvatar";
import { usePersonPhoto } from "./photo";

const ANDROID = Platform.OS === "android";

/**
 * Android's tab roots hold their main action to create in a floating action button (Material 3: `Fab`), never a "+"
 * in the bar: Conversas' "Novo", the Drive's new file, Agentes' new agent.
 */
export const FAB_HERE = ANDROID;

/**
 * The workspace's logo in the bar, and your photo on its corner. Android's is Material 3's bar avatar
 * (AppBarTokens.AvatarSize 32), with a 16 photo. The swipe to You forms the same mark in its sky (`features/you-sky`).
 */
export const ORG = ANDROID ? 32 : 34;
export const ME = ANDROID ? 16 : 18;
/** The ring around your photo, in the page's color, lifting it off the logo. */
export const RING = 2;
/** The mark's box past the logo: room for the photo on its corner. */
export const MARK_ROOM = 6;
/** Android: the mark centred in Material's 48 target, pressed with an icon button's 40 ripple (its 20 radius). */
const TARGET = 48;
const RIPPLE_RADIUS = 20;

/** The tabs' "New" (start a conversation or create something): the bar's "+" on iOS, Conversas' FAB on Android. */
export const openNew = () => router.push("/new");

/**
 * Your name and photo as the directory has them (as Você shows them): `me` comes from the session, which the server
 * caches for minutes, so a new photo only reached the bar later. A personal workspace's mark (ADR 0159).
 */
export function useMyFace(): { name: string; photo: ReturnType<typeof usePersonPhoto> } {
  const me = useMe();
  const meId = useMeId();
  const dir = useDirectory();
  const mine = meId ? dir.memberById.get(meId) : undefined;
  const photo = usePersonPhoto(mine?.avatarUrl ?? mine?.image ?? me.data?.user.image);
  return { name: me.data?.user.name ?? "", photo };
}

/**
 * The bar of the tab roots: the workspace you are in (its logo, your photo small on its corner) opens Você; "+" on the
 * right pushes "New" (start a conversation or create something), in the native bar, on iOS. Android has no "+" there:
 * its tab roots create from their FAB (`FAB_HERE`), and the mark ends the bar (`trail`), after its buttons, where
 * Material 3 puts a bar's avatar, so the bar's title starts at the bar's edge; a pane's bar (ADR 0212) has no place
 * after its buttons, so there it stays at the start (`left`), as on iOS. A personal workspace (ADR 0159) is yours: your
 * photo alone, at the logo's size, and the label names only Você. A tab root's screen in a section sheet (the
 * iPhone's toolbar) has no mark: You opens from Chats, under the sheet, and the sheet's close or the system's back
 * leads its bar (a leading item of its own would stand in the back button's place).
 */
export function useTabHeader(): { left: ReactNode; trail: ReactNode; actions: HeaderAction[] } {
  const { t } = useTranslation();
  const { org } = useOrg();
  const personal = isPersonal(org);
  const c = useColors();
  const face = useMyFace();
  const pane = usePane();
  const inSheet = useContext(InSectionSheet);
  const trailing = ANDROID && pane === null;
  const actions: HeaderAction[] = FAB_HERE
    ? []
    : [{ icon: "plus", sf: "plus", label: t("mobile.new.title"), onPress: openNew }];
  const mark = personal ? (
    <PersonAvatar name={face.name || "?"} size={ORG} photo={face.photo} />
  ) : (
    <>
      <OrgAvatar logo={org?.logo} size={ORG} />
      <View style={[styles.me, { borderColor: c.bg, backgroundColor: c.bg }]}>
        <PersonAvatar name={face.name || "?"} size={ME} photo={face.photo} />
      </View>
    </>
  );
  const button = (
    <Pressable
      // On Chats the swipe's sky plays (`playYouSky`, ADR 0035); anywhere else, or with reduced motion, the push.
      onPress={() => {
        if (!playYouSky()) router.push("/me");
      }}
      // Holding the mark opens the workspaces as a sheet (ADR 0154), felt as it commits (a light tap on iOS, the
      // system's long-press feedback on Android); the sheet is the system's form sheet. A tap still opens Você.
      onLongPress={() => {
        if (ANDROID) haptics.medium();
        else haptics.light();
        router.push("/workspaces-sheet");
      }}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={org?.name && !personal ? `${t("mobile.me.title")}, ${org.name}` : t("mobile.me.title")}
      accessibilityHint={t("mobile.me.workspacesHoldHint")}
      // Android: Material's 48 target around the mark, with the bar's ripple; iOS: the mark itself, its target
      // grown past it and a fade under the finger.
      {...(ANDROID
        ? { android_ripple: rippleOf(c.ripple, { borderless: true, radius: RIPPLE_RADIUS }), style: styles.target }
        : {
            hitSlop: 6,
            style: ({ pressed }: { pressed: boolean }) => [
              personal ? styles.solo : styles.box,
              pressed ? styles.pressed : null,
            ],
          })}
    >
      {ANDROID ? <View style={personal ? styles.solo : styles.box}>{mark}</View> : mark}
    </Pressable>
  );
  if (inSheet) return { left: undefined, trail: undefined, actions };
  return { left: trailing ? undefined : button, trail: trailing ? button : undefined, actions };
}

const styles = StyleSheet.create({
  // Room for the photo on the logo's corner.
  box: { width: ORG + MARK_ROOM, height: ORG + MARK_ROOM },
  // A personal workspace: your photo alone.
  solo: { width: ORG, height: ORG },
  target: { width: TARGET, height: TARGET, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
  me: { position: "absolute", right: 0, bottom: 0, borderRadius: (ME + RING * 2) / 2, borderWidth: RING },
});
