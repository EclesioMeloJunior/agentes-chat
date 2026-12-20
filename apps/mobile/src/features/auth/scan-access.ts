export type ScanAccess = "loading" | "allow" | "settings" | "camera" | "retry";

/** The scanner also opens directly from the sign-in menu, without an address screen underneath. */
export const scanAddressRoute = (path: string) => (path === "/me/scan" ? "/me/team-server" : "/server");

type ReadPermission = () => Promise<{ granted: boolean; canAskAgain: boolean }>;

/**
 * A stalled native permission check must still leave a way to connect. A slow answer is
 * useful until another check starts (for example on return from Settings) or we leave.
 * A timeout says nothing about whether the camera is allowed.
 */
export function createScanAccess(
  camera: { getCameraPermissionsAsync: ReadPermission; requestCameraPermissionsAsync: ReadPermission },
  show: (access: ScanAccess) => void,
  waitMs = 2000,
) {
  let current: { asking: boolean; timer: ReturnType<typeof setTimeout> } | undefined;
  const cancel = () => {
    if (current) clearTimeout(current.timer);
    current = undefined;
  };
  const check = (mode: "refresh" | "ask" | "retry" = "refresh") => {
    // Android can resume before Expo records “don't ask again”. Let the prompt answer
    // even if the retry button has appeared, unless the user explicitly tries again.
    if (current?.asking && mode !== "retry") return;
    cancel();
    const pending = { asking: mode === "ask", timer: setTimeout(() => show("retry"), waitMs) };
    current = pending;
    const finish = (access: ScanAccess) => {
      if (current !== pending) return;
      cancel();
      show(access);
    };
    const answer = pending.asking ? camera.requestCameraPermissionsAsync() : camera.getCameraPermissionsAsync();
    void answer.then(
      ({ granted, canAskAgain }) => finish(granted ? "camera" : canAskAgain ? "allow" : "settings"),
      () => finish("retry"),
    );
  };
  return { check, cancel };
}
