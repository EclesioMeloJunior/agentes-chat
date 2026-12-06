import { useState } from "react";
import { Platform, Text as RNText, StyleSheet, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DOCK_SIDE } from "@/features/chat/screen/constants";
import { PushedHeader } from "@/features/shared/parts";
import { Composer, SCREEN_X } from "@/ui";
import { ToastAnchorInView } from "@/ui/Toast";
import { useTheme } from "@/ui/theme";

/**
 * Measuring builds only: a conversation's page reduced to its bar and its foot: the system's bar with the name, a few
 * lines standing for messages, and the composer at the foot as a conversation docks it.
 */
export default function PreviewKitChat() {
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  // The dock's height, which Android's snackbar keeps over, as the conversation publishes it (ChatScreen's DockRoom).
  const [dock, setDock] = useState(0);
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <PushedHeader title="Atlas" />
      <View style={styles.messages}>
        {["Bom dia! O relatório de vendas está no Drive.", "Quer que eu mande para o time?"].map((line) => (
          <View key={line} style={[styles.bubble, { backgroundColor: colors.plate }]}>
            <RNText style={{ color: colors.ink, fontSize: 16 }}>{line}</RNText>
          </View>
        ))}
      </View>
      <KeyboardStickyView>
        {/* Inset from the sides and the foot as the conversation's dock does (ChatDock's `composer`, ChatScreen's
            `bottomPad`): the bar has no side inset of its own. */}
        <View
          style={[styles.dock, { paddingBottom: Math.max(safe.bottom, 10) }]}
          onLayout={(e) => setDock(Math.round(e.nativeEvent.layout.height))}
        >
          <Composer placeholder="Mensagem" onSend={() => {}} onPlus={() => {}} />
        </View>
        {Platform.OS === "android" ? <ToastAnchorInView height={dock} ridesKeyboard /> : null}
      </KeyboardStickyView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  messages: { flex: 1, justifyContent: "flex-end", gap: 8, paddingHorizontal: SCREEN_X, paddingBottom: 12 },
  dock: { paddingHorizontal: DOCK_SIDE, paddingTop: 6 },
  bubble: { alignSelf: "flex-start", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, maxWidth: "80%" },
});
