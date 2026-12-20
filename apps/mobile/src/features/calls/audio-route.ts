import { AndroidAudioTypePresets, AudioSession } from "@livekit/react-native";
import { Platform } from "react-native";

/** The call's audio session: a voice call's mode, Bluetooth and headsets first, the loudspeaker by default. */
export async function startCallAudioSession() {
  await AudioSession.configureAudio({
    android: {
      preferredOutputList: ["bluetooth", "headset", "speaker", "earpiece"],
      audioTypeOptions: AndroidAudioTypePresets.communication,
    },
    ios: { defaultOutput: "speaker" },
  });
  await AudioSession.startAudioSession();
}

export const stopCallAudioSession = () => AudioSession.stopAudioSession();

export async function routeToSpeaker(on: boolean) {
  if (Platform.OS === "ios") {
    await AudioSession.setAppleAudioConfiguration({
      audioCategory: "playAndRecord",
      audioCategoryOptions: on ? ["allowBluetooth", "defaultToSpeaker"] : ["allowBluetooth"],
      audioMode: "voiceChat",
    });
    return;
  }
  await AudioSession.selectAudioOutput(on ? "speaker" : "earpiece");
}
