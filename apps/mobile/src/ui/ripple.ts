import { Platform, type PressableAndroidRippleConfig } from "react-native";

/**
 * Android's press: Material 3's state layer, which the system draws as a ripple from the finger (`android_ripple` on a
 * Pressable). `color` is the theme's `ripple`. `borderless` for an icon button with no container (the ripple is a
 * circle of `radius` around it, Material's 20 for a 40dp button); otherwise it fills the pressable's own shape, which
 * a rounded pressable clips with `overflow: "hidden"`. `foreground` draws it over the content (a row with an image).
 * iOS presses its own way (`PressScale`, `RowPressable`): none there.
 */
export function rippleOf(
  color: string,
  options: { borderless?: boolean; radius?: number; foreground?: boolean } = {},
): PressableAndroidRippleConfig | undefined {
  if (Platform.OS !== "android") return undefined;
  return {
    color,
    ...(options.borderless ? { borderless: true } : {}),
    ...(options.radius !== undefined ? { radius: options.radius } : {}),
    ...(options.foreground ? { foreground: true } : {}),
  };
}
