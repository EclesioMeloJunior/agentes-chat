/** The first eight rooms of an agent's camera (the rest are in `./more.ts`). */
import { spriteBody } from "../agent/engine.js";
import { SKY_TONES, TEAM_NIGHT } from "../sky/math";
import {
  books,
  bulbs,
  desk,
  disc,
  flicker,
  GREENS,
  glow,
  grad,
  H,
  hh,
  M,
  monitor,
  mug,
  plant,
  R,
  rain,
  type Scene,
  screen,
  skyline,
  snow,
  spr,
  steam,
  W,
  windowAt,
  word,
} from "./kit";

const WALL = ["#f1e9de", "#ebe2d6", "#e4dacc"];

export const SCENES: Scene[] = [
  {
    id: "office",
    key: { side: -1, color: "#fff0cc", a: 0.3 },
    screenGlow: "#9cc3ff",
    far(g) {
      grad(g, -M, -M, W + 2 * M, H + 2 * M, WALL, "h");
      windowAt(g, 8, 8, 36, 44, "#f8f5f0", () => {
        grad(g, 8, 8, 36, 44, [SKY_TONES[4], SKY_TONES[5], SKY_TONES[6], SKY_TONES[7]] as string[]);
        disc(g, 18, 18, 3, "#ffffff");
        disc(g, 22, 17, 4, "#ffffff");
        disc(g, 26, 19, 2, "#ffffff");
        for (let i = 0; i < 9; i++) disc(g, 8 + i * 5, 50 - hh(i) * 4, 5, GREENS[1 + (i % 3)] as string);
      });
      for (let y = 10; y < 30; y += 3) R(g, 8, y, 36, 1, "#f4efe6");
      // Sun through the blinds: slanted bars on the wall, the light's direction.
      g.globalAlpha = 0.45;
      for (let y = 14; y < 66; y++)
        for (let b = 0; b < 5; b++) {
          const x0 = 50 + (y - 14) * 0.7 + b * 9;
          if (((y + b) & 3) !== 0) R(g, x0, y, 5, 1, "#fff6df");
        }
      g.globalAlpha = 1;
      R(g, 114, 12, 26, 18, "#6b4a33");
      grad(g, 116, 14, 22, 14, ["#f6c27a", "#f29a6b", "#b8567a"]);
      for (let i = 0; i < 22; i++) R(g, 116 + i, 24 + Math.round(Math.sin(i * 0.5) * 2), 1, 4, "#5b3a5a");
    },
    mid(g) {
      R(g, 104, 42, 56, 2, "#8a5d3c");
      R(g, 104, 44, 56, 1, "#5e3e27");
      books(g, 108, 42, 30, 3);
      plant(g, 148, 41, 0.7, -1, "#e9e4da");
      plant(g, 20, 66, 1.4, -1);
      monitor(g, 26, 46, 26, 17);
      glow(g, 39, 54, 20, "#8fb7ff", 0.12);
    },
    front(g) {
      desk(g, 70, "#c08a5a", "#8e5d3a");
      R(g, 62, 71, 36, 3, "#d9dce3");
      for (let i = 0; i < 16; i++) R(g, 63 + i * 2, 72, 1, 1, "#aeb3be");
      R(g, 102, 72, 6, 2, "#d9dce3");
      mug(g, 116, 62, "#f2efe9");
      plant(g, 40, 70, 0.6, -1, "#e9e4da");
    },
    live(l, t) {
      screen(l.mid, 26, 46, 26, 17, t * 1.4);
      steam(l.front, 119, 61, t);
      // Dust in the sun.
      l.far.globalAlpha = 0.7;
      for (let i = 0; i < 7; i++)
        R(
          l.far,
          54 + ((hh(i) * 50 + t * (1 + hh(i + 1))) % 50),
          20 + ((hh(i + 2) * 40 + t * 0.7) % 40),
          1,
          1,
          "#ffffff",
        );
      l.far.globalAlpha = 1;
    },
  },
  {
    id: "bedroom",
    key: { side: 1, color: "#ffc27f", a: 0.38 },
    screenGlow: "#86a8ff",
    night: true,
    far(g) {
      grad(
        g,
        -M,
        -M,
        W + 2 * M,
        H + 2 * M,
        [TEAM_NIGHT[2], TEAM_NIGHT[3], TEAM_NIGHT[4], TEAM_NIGHT[5]] as string[],
        "h",
      );
      windowAt(g, 104, 8, 44, 42, "#1a2240", () => {
        grad(g, 104, 8, 44, 42, [TEAM_NIGHT[0], TEAM_NIGHT[1], TEAM_NIGHT[3]] as string[]);
        disc(g, 138, 16, 3, "#f4f1d8");
        skyline(g, 104, 24, 44, 50, "#0b1430", "#f0b860", 4, null);
      });
      R(g, 14, 12, 20, 26, "#e8edf7");
      grad(g, 15, 13, 18, 24, [SKY_TONES[3], SKY_TONES[5], SKY_TONES[6]] as string[]);
      spr(g, 19, 20, spriteBody("violet"), "#ffffff", 1);
      spr(g, 24, 26, spriteBody("sky"), "#ffffff", 1);
    },
    mid(g) {
      R(g, -M, 44, 52, 10, "#2b3160");
      R(g, -M, 44, 52, 1, "#3a4278");
      R(g, -M, 54, 56, 16, "#4b5bb0");
      for (let i = 0; i < 8; i++) R(g, -M + i * 7, 56 + (i % 2) * 5, 3, 3, "#5d6dc4");
      R(g, 4, 50, 14, 6, "#cdd5f2");
      R(g, 22, 50, 14, 6, "#c2cbee");
    },
    front(g) {
      desk(g, 70, "#6a4a3a", "#4a3226");
      R(g, 124, 66, 10, 4, "#2b2b33");
      R(g, 128, 46, 2, 20, "#2b2b33");
      R(g, 118, 40, 16, 7, "#e9b45e");
      R(g, 118, 46, 16, 1, "#b8833a");
      R(g, 66, 72, 28, 2, "#1f2230");
      R(g, 28, 71, 14, 3, "#e2e6ef");
      R(g, 30, 71, 10, 1, "#9aa3b8");
    },
    live(l, t) {
      rain(l.far, 104, 8, 44, 42, t, "#9fb8ff");
      bulbs(l.far, -4, 10, 98, 12, 6, t);
      const f = flicker(t, 2);
      glow(l.front, 126, 50, 26, "#ffc27f", 0.24 * f);
      glow(l.mid, 126, 30, 34, "#ffb35c", 0.1 * f);
    },
  },
  {
    id: "lounge",
    key: { side: -1, color: "#ffd7a0", a: 0.32 },
    seat: 82,
    far(g) {
      grad(g, -M, -M, W + 2 * M, 64, ["#2b2a5e", "#4c3a78", "#8a4f86", "#d06a78", "#f29a6b", "#ffcf96"]);
      skyline(g, -M, 30, W + 2 * M, 58, "#3a2c55", "#ffd08a", 11, null);
      skyline(g, -M, 40, W + 2 * M, 58, "#2a2040", "#ffe2a8", 23, null);
      for (let x = 0; x < W; x += 40) R(g, x, -M, 2, 64, "#1c1830");
      R(g, -M, 56, W + 2 * M, 2, "#1c1830");
      grad(g, -M, 58, W + 2 * M, 40, ["#3c3048", "#2e2538"]);
    },
    mid(g) {
      R(g, 28, 54, 104, 18, "#6d4c7d");
      R(g, 28, 54, 104, 2, "#82609a");
      R(g, 22, 60, 10, 24, "#5d3f6c");
      R(g, 128, 60, 10, 24, "#5d3f6c");
      R(g, 36, 58, 18, 10, "#e6b35a");
      R(g, 106, 58, 18, 10, "#5fa6a0");
      R(g, 13, 20, 2, 64, "#2a2230");
      R(g, 7, 80, 14, 2, "#2a2230");
      R(g, 6, 12, 16, 9, "#f2d6a2");
      R(g, 6, 20, 16, 1, "#c9a56e");
      plant(g, 148, 72, 1.8, -1, "#2d2a38");
    },
    front(g) {
      R(g, -M, 80, W + 2 * M, 3, "#4b3428");
      grad(g, -M, 83, W + 2 * M, 14, ["#3b2a22", "#24180f"]);
      R(g, 44, 75, 16, 5, "#3f6aa8");
      R(g, 46, 73, 14, 2, "#e8e0cf");
      mug(g, 104, 72, "#d8e6e1", -1);
    },
    live(l, t) {
      const f = flicker(t, 5);
      glow(l.mid, 14, 22, 30, "#ffd7a0", 0.16 * f);
      glow(l.mid, 14, 16, 10, "#fff1c9", 0.3 * f);
      steam(l.front, 107, 71, t, 4, 10);
      const px = ((t * 4) % (W + 40)) - 20;
      R(l.far, px, 10, 2, 1, "#2b2a5e");
      if (Math.sin(t * 6) > 0.6) R(l.far, px + 2, 10, 1, 1, "#ff6b6b");
    },
  },
  {
    id: "open",
    key: { side: 0, color: "#ffffff", a: 0.22 },
    screenGlow: "#a8c8ff",
    far(g) {
      grad(g, -M, -M, W + 2 * M, 16, ["#f2f4f8", "#e3e7ee"]);
      for (let i = 0; i < 6; i++) R(g, 6 + i * 28, 2, 16, 2, "#ffffff");
      windowAt(
        g,
        -M,
        14,
        W + 2 * M,
        24,
        "#c9d0db",
        () => {
          grad(g, -M, 14, W + 2 * M, 24, [SKY_TONES[5], SKY_TONES[6], SKY_TONES[7]] as string[]);
          skyline(g, -M, 20, W + 2 * M, 38, "#b9c9e2", "#dfe9f8", 31, null);
        },
        5,
      );
      grad(g, -M, 38, W + 2 * M, H, ["#d6dbe3", "#c4cad4", "#b7bec9"]);
    },
    mid(g) {
      const row = (y: number, k: number, colors: string[], seed: number) => {
        for (let i = 0; i < colors.length; i++) {
          const x = 4 + i * Math.round(36 * k) + (seed % 2) * 10;
          R(g, x, y, Math.round(26 * k), Math.round(2 * k), "#eef1f5");
          R(g, x + Math.round(4 * k), y - Math.round(8 * k), Math.round(10 * k), Math.round(7 * k), "#262a33");
          R(g, x + Math.round(5 * k), y - Math.round(7 * k), Math.round(8 * k), Math.round(5 * k), "#3c5a96");
        }
      };
      row(44, 1, ["sky", "rose", "amber", "teal", "violet"], 1);
      row(58, 1.3, ["indigo", "green", "rose", "sky"], 0);
      R(g, -M, 62, W + 2 * M, 1, "#aab2bf");
    },
    front(g) {
      desk(g, 70, "#eef1f5", "#c7ced8", false);
      R(g, 64, 71, 32, 3, "#dfe3ea");
      plant(g, 132, 70, 0.9, 0, "#f2f2f2");
      mug(g, 28, 62, "#3b82f6", 0);
    },
    live(l, t) {
      const at = (_row: number, i: number, k: number, seed: number) =>
        4 + i * Math.round(36 * k) + (seed % 2) * 10 + Math.round(16 * k);
      const colors = [
        ["sky", "rose", "amber", "teal", "violet"],
        ["indigo", "green", "rose", "sky"],
      ];
      colors.forEach((list, r) => {
        const k = r ? 1.3 : 1;
        const y = r ? 58 : 44;
        list.forEach((c, i) => {
          const bob = Math.sin(t * 2 + i * 1.7 + r) > 0.7 ? 1 : 0;
          const closed = (t + i * 1.3 + r) % 4.1 < 0.15;
          spr(l.mid, at(r, i, k, r ? 0 : 1), y - 9 - bob, spriteBody(c as never), "#ffffff", 1, closed);
        });
      });
      const wx = ((t * 7) % (W + 30)) - 15;
      spr(l.mid, wx, 33 + (Math.floor(t * 6) % 2), spriteBody("graphite"), "#ffffff", 1);
    },
  },
  {
    id: "cafe",
    key: { side: 0, color: "#ffd59a", a: 0.28 },
    far(g) {
      R(g, -M, -M, W + 2 * M, H + 2 * M, "#8f4f3c");
      for (let y = -M; y < H + M; y += 4) {
        R(g, -M, y + 3, W + 2 * M, 1, "#6e3a2c");
        for (let x = -M + ((y / 4) % 2 ? 0 : 4); x < W + M; x += 8) {
          R(g, x, y, 1, 3, "#6e3a2c");
          if (hh(x * 1.3 + y) > 0.6) R(g, x + 1, y, 6, 1, "#a45d47");
          if (hh(x * 3.7 + y) > 0.8) R(g, x + 2, y + 1, 4, 2, "#7f4433");
        }
      }
      windowAt(g, 6, 10, 36, 38, "#2c2f2a", () => {
        grad(g, 6, 10, 36, 38, ["#cfe3f2", "#e9f0f2", "#d9d2c5"]);
        R(g, 6, 38, 36, 10, "#9c9a92");
        R(g, 10, 26, 10, 12, "#c98f6b");
        R(g, 26, 22, 14, 16, "#b7c4cf");
      });
      R(g, 98, 6, 52, 34, "#6b4a33");
      R(g, 100, 8, 48, 30, "#2b3330");
      for (let r = 0; r < 6; r++) {
        R(g, 104, 12 + r * 4, 16 + Math.floor(hh(r) * 12), 1, "#d9ddd6");
        R(g, 136, 12 + r * 4, 6, 1, "#f0c27a");
      }
    },
    mid(g) {
      R(g, -M, 50, W + 2 * M, 3, "#d2b48a");
      grad(g, -M, 53, W + 2 * M, 20, ["#5a3b2c", "#432b20"]);
      R(g, 102, 34, 30, 16, "#b8bec7");
      R(g, 102, 34, 30, 2, "#dfe3e8");
      R(g, 106, 40, 6, 6, "#3a3d44");
      R(g, 120, 40, 6, 6, "#3a3d44");
      R(g, 108, 46, 2, 3, "#2a2c31");
      R(g, 122, 46, 2, 3, "#2a2c31");
      for (let i = 0; i < 4; i++) R(g, 136 + i * 5, 45, 4, 5, "#f4efe6");
      plant(g, 20, 50, 0.8, 0, "#e8e1d4");
    },
    front(g) {
      R(g, 8, 76, 144, 3, "#ece2d4");
      grad(g, 8, 79, 144, 18, ["#d8cbb8", "#b9aa94"]);
      R(g, 106, 73, 14, 2, "#f6f3ee");
      R(g, 109, 67, 8, 6, "#f6f3ee");
      R(g, 110, 67, 6, 1, "#6b3f22");
      R(g, 117, 68, 2, 3, "#f6f3ee");
      R(g, 36, 72, 12, 4, "#d9a055");
      R(g, 38, 71, 8, 1, "#e8b86c");
    },
    live(l, t) {
      for (const [x, ph] of [
        [42, 0],
        [118, 1.3],
      ] as [number, number][]) {
        const sway = Math.sin(t * 0.9 + ph) * 1.5;
        for (let y = -M; y < 12; y++) R(l.mid, x + (sway * (y + M)) / 18, y, 1, 1, "#2a221c");
        const cx = x + sway;
        R(l.mid, cx - 5, 12, 11, 4, "#2f3b33");
        R(l.mid, cx - 6, 15, 13, 1, "#24302a");
        const f = flicker(t, ph * 10);
        glow(l.mid, cx, 18, 22, "#ffd59a", 0.18 * f);
        R(l.mid, cx - 1, 16, 3, 2, "#fff1c9");
      }
      steam(l.front, 112, 66, t, 4, 12);
      if (t % 7 < 2.2) steam(l.mid, 110, 48, t * 3, 7, 10);
    },
  },
  {
    id: "studio",
    key: { side: -1, color: "#d9ccff", a: 0.24 },
    night: true,
    far(g) {
      R(g, -M, -M, W + 2 * M, H + 2 * M, "#1b1a26");
      for (let y = 12; y < 54; y += 6)
        for (let x = 18; x < 142; x += 6) {
          const a = ((x + y) / 6) % 2;
          grad(g, x, y, 6, 6, a ? ["#34314a", "#26243a"] : ["#26243a", "#34314a"], a ? "v" : "h");
        }
      R(g, 64, 2, 32, 8, "#2a1416");
    },
    mid(g) {
      for (const x of [4, 140]) {
        R(g, x, 38, 16, 26, "#14141c");
        disc(g, x + 8, 46, 4, "#2b2b38");
        disc(g, x + 8, 46, 2, "#121218");
        disc(g, x + 8, 57, 3, "#2b2b38");
      }
      R(g, 0, 64, 24, 2, "#3a3848");
      R(g, 136, 64, 24, 2, "#3a3848");
    },
    front(g) {
      desk(g, 72, "#2f2c3a", "#211f2b", false);
      R(g, 44, 72, 40, 4, "#3a3748");
      for (let i = 0; i < 8; i++) R(g, 46 + i * 5, 73, 3, 1, "#8a87a0");
      // The boom arm comes in from the right, the mic hangs beside the agent's face, its pop filter in front.
      for (let i = 0; i < 44; i++) R(g, 166 - i, 4 + i * 0.8, 2, 2, "#2a2a33");
      R(g, 121, 36, 2, 6, "#2a2a33");
      R(g, 118, 42, 8, 20, "#3b3b46");
      R(g, 119, 43, 6, 18, "#55556a");
      for (let y = 44; y < 60; y += 2) R(g, 119, y, 6, 1, "#3b3b46");
      disc(g, 110, 52, 7, "#1d1d26");
      g.globalAlpha = 0.55;
      disc(g, 110, 52, 6, "#3e3e52");
      g.globalAlpha = 1;
    },
    live(l, t, level) {
      const pulse = 0.6 + 0.4 * Math.sin(t * 0.7);
      for (let x = 18; x < 142; x++) {
        const hue = Math.sin(x * 0.05 + t * 0.6);
        R(l.far, x, 54, 1, 1, hue > 0 ? "#8a7cff" : "#46c2ff");
      }
      glow(l.far, 50, 54, 40, "#8a7cff", 0.16 * pulse);
      glow(l.far, 110, 54, 40, "#46c2ff", 0.14 * pulse);
      const on = level > 0.04;
      R(l.far, 64, 2, 32, 8, on ? "#c8262f" : "#3a1a1c");
      word(l.far, 68, 4, "ON AIR", on ? "#ffe3e3" : "#6b3a3c");
      if (on) glow(l.far, 80, 6, 22, "#ff3b3b", 0.2);
      for (let i = 0; i < 6; i++) {
        const lit = level * 6 > i;
        R(l.front, 88 + i * 3, 73, 2, 2, lit ? (i > 4 ? "#ff6b6b" : i > 3 ? "#ffd36b" : "#5be38a") : "#3f3c4e");
      }
    },
  },
  {
    id: "rooftop",
    key: { side: 1, color: "#ffb47e", a: 0.32 },
    seat: 84,
    far(g) {
      grad(g, -M, -M, W + 2 * M, 66, ["#3b3f86", "#6a5aa6", "#b56fa0", "#f08f84", "#ffc391", "#ffe2a8"]);
      disc(g, 128, 50, 8, "#fff0b8");
      skyline(g, -M, 40, W + 2 * M, 62, "#4b3d6e", "#ffd08a", 7, null);
    },
    mid(g) {
      R(g, -M, 58, W + 2 * M, 14, "#7a6274");
      R(g, -M, 58, W + 2 * M, 2, "#937a8b");
      for (const x of [10, 34, 126, 148]) plant(g, x, 58, 1.1, 1, "#5a4a5a");
      R(g, 4, 10, 2, 50, "#3a2f3f");
      R(g, 154, 10, 2, 50, "#3a2f3f");
    },
    front(g) {
      desk(g, 76, "#b07a52", "#7e5438");
      R(g, 112, 66, 6, 10, "#f6e7a6");
      R(g, 112, 66, 6, 3, "#e9d57a");
      R(g, 115, 62, 1, 6, "#ffffff");
    },
    live(l, t) {
      for (let i = 0; i < 5; i++) {
        const x = ((hh(i) * 200 + t * (1.5 + hh(i + 1))) % 200) - 20;
        const y = 6 + hh(i + 4) * 24;
        l.far.globalAlpha = 0.85;
        spr(l.far, x, y, "#fff4ec", "#d98aa0", i % 2 ? 1 : 2);
        l.far.globalAlpha = 1;
      }
      bulbs(l.mid, 5, 12, 155, 12, 10, t, 8);
    },
  },
  {
    id: "cabin",
    key: { side: 1, color: "#ff9d5c", a: 0.4 },
    night: true,
    far(g) {
      for (let y = -M; y < H + M; y += 5) {
        grad(g, -M, y, W + 2 * M, 5, ["#8a5a3a", "#6b4630", "#4f3322"]);
        for (let x = -M; x < W + M; x += 23) R(g, x + ((y * 7) % 11), y + 2, 1, 1, "#3f2819");
      }
      windowAt(g, 12, 12, 32, 30, "#3a2618", () => {
        grad(g, 12, 12, 32, 30, [TEAM_NIGHT[2], TEAM_NIGHT[4], TEAM_NIGHT[6]] as string[]);
        for (let i = 0; i < 6; i++) disc(g, 14 + i * 6, 44, 6, "#dfe8f7");
        R(g, 26, 26, 1, 8, "#2b2b3a");
        for (let k = 0; k < 5; k++) R(g, 24 + (k % 2) * 3, 28 + k * 2, 2, 1, "#2b4a3a");
      });
      R(g, 106, 24, 46, 50, "#7c7f87");
      for (let y = 24; y < 74; y += 4)
        for (let x = 106 + ((y / 4) % 2) * 3; x < 152; x += 7)
          R(g, x, y, 6, 3, hh(x + y) > 0.5 ? "#8d9099" : "#6c6f78");
      R(g, 116, 46, 26, 24, "#1a1210");
      R(g, 104, 22, 50, 3, "#5a3a26");
    },
    mid(g) {
      for (let i = 0; i < 4; i++) R(g, 88 + (i % 2) * 3, 62 - i * 3, 14, 3, i % 2 ? "#7a5236" : "#8e6040");
      plant(g, 60, 64, 0.9, 1, "#5a3a26");
    },
    front(g) {
      desk(g, 74, "#9a6a46", "#6e4a30");
      mug(g, 30, 66, "#c84a3a", 1);
      R(g, 66, 75, 26, 2, "#e8e0cf");
    },
    live(l, t) {
      snow(l.far, 12, 12, 32, 30, t);
      const f = flicker(t * 1.7, 9);
      for (let i = 0; i < 9; i++) {
        const h = 4 + Math.abs(Math.sin(t * 5 + i * 1.3)) * 10 * f;
        const c = i % 3 === 0 ? "#ffd35c" : i % 3 === 1 ? "#ff8a3a" : "#ff5a2a";
        R(l.far, 119 + i * 2.4, 70 - h, 2, h, c);
      }
      glow(l.far, 129, 62, 26, "#ff9d5c", 0.26 * f);
      glow(l.front, 140, 70, 40, "#ff9d5c", 0.1 * f);
      steam(l.front, 33, 65, t, 4, 10);
    },
  },
];
