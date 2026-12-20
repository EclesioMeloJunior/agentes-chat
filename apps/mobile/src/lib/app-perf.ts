import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ViewProps } from "react-native";

interface AppPerfNativeModule {
  hasAvatar(key: string): boolean;
  storeAvatar(key: string, bytes: Uint8Array, scale: number): boolean;
  preconnect(url: string): void;
}

const native = requireOptionalNativeModule<AppPerfNativeModule>("AppPerf");

/** Whether this build includes the native AppPerf module (cached static avatar view & preconnect). */
export const HAS_STATIC_AVATAR = native !== null;

/** Native UIImageView / ImageView backed by an in-memory decoded image cache (zero GPU Canvas per row). */
export const StaticAvatarView = native
  ? requireNativeView<ViewProps & { avatarKey: string }>("AppPerf", "StaticAvatarView")
  : null;

/** Whether `key` is already decoded and cached in native memory. */
export function hasNativeAvatar(key: string): boolean {
  return native ? native.hasAvatar(key) : false;
}

/** Stores PNG bytes in native memory under `key` at display `scale`, decoded once for zero-cost scroll blits. */
export function storeNativeAvatar(key: string, bytes: Uint8Array, scale: number): boolean {
  return native ? native.storeAvatar(key, bytes, scale) : false;
}

/** Warms DNS + TCP + TLS to `url` on a native background thread (no-op if already warmed). */
export function preconnectServer(url: string): void {
  native?.preconnect(url);
}
