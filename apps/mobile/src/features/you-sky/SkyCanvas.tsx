import type { SkyHour } from "@agenteschat/ui/sky/workspace";
import { Canvas, Fill, Shader, Skia, type SkRuntimeEffect } from "@shopify/react-native-skia";
import type { SharedValue } from "react-native-reanimated";
import { paletteUniform, rgba } from "@/sky/math";
import { YOU_SKY_SHADER } from "./shader";

let compiled: SkRuntimeEffect | null | undefined;

/**
 * The sky's shader, compiled once; null if the device refuses it (then the move stays off and the mark pushes You).
 */
export function youSkyEffect(): SkRuntimeEffect | null {
  if (compiled === undefined) {
    try {
      compiled = Skia.RuntimeEffect.Make(YOU_SKY_SHADER);
    } catch {
      compiled = null;
    }
    if (!compiled) console.warn("the swipe to You's sky shader did not compile");
  }
  return compiled;
}

export type SkyUniforms = Record<string, number | number[]>;

/**
 * Every uniform the shader declares, at rest (Skia wants each one): the workspace sky's palette and hour, the box and
 * where it stands in the window, no band, no mark, no lift. Each user lays what moves over it on the UI thread.
 */
export function skyBase(
  sky: { hour: SkyHour; top: number; tones: readonly string[] },
  width: number,
  height: number,
  origin: readonly [number, number],
  under: string,
): SkyUniforms {
  const { pal, last } = paletteUniform(sky.tones);
  return {
    size: [width, height],
    px: 4,
    t: 0,
    last,
    fade: 2,
    fadeTop: 0,
    fadeLeft: [0, 0],
    clear: 0,
    pal,
    hour: sky.hour === "day" ? 0 : 1,
    top: sky.top,
    origin: [origin[0], origin[1]],
    reach: 0,
    dens: 0,
    clearing: 0,
    mark: [0, 0],
    markBox: [0, 0],
    markScale: 1,
    markOn: 0,
    logo: [0, 0, 0, 0],
    logoCut: [0, 0],
    photo: [0, 0, 0, 0],
    photoN: 1,
    logoP: 0,
    photoP: 0,
    morph: 0,
    foot: height + 1000,
    headH: 0,
    room: 0,
    under: rgba(under),
  };
}

/** The sky over a box `width` × `height`, its uniforms from the UI thread (nothing on the JS thread per frame). */
export function SkyCanvas({
  width,
  height,
  uniforms,
}: {
  width: number;
  height: number;
  uniforms: SharedValue<SkyUniforms>;
}) {
  const effect = youSkyEffect();
  if (!effect || width <= 0 || height <= 0) return null;
  return (
    <Canvas style={{ width, height }}>
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
