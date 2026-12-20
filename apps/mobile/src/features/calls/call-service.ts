import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

/**
 * The call's ongoing notification on Android (modules/call-service): a foreground service that keeps the microphone,
 * and the camera while it is on, open with the app in the background. iOS keeps a call's audio through its background
 * audio mode, so there it is nothing; so is a build without the module.
 */
interface CallServiceNative {
  start(text: string, mic: boolean, camera: boolean): boolean;
  stop(): void;
}

const native = Platform.OS === "android" ? requireOptionalNativeModule<CallServiceNative>("CallService") : null;

export function startCallService(text: string, mic: boolean, camera: boolean) {
  try {
    native?.start(text, mic, camera);
  } catch {
    // Without it the call goes on while the app is in view.
  }
}

export function stopCallService() {
  try {
    native?.stop();
  } catch {
    // Nothing was running.
  }
}
