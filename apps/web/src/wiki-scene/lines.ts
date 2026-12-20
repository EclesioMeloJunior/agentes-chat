import { type Agent, clamp, css, GROUND, mix, type Node, SLATE, type Stage, type View } from "./core";

/**
 * Lines: every folder a metro line, every page a station in reading order; a link to another folder is a transfer.
 * Lines run on the map's four directions (across, down and the two diagonals), two to a direction, bent 45° at
 * their ends; agents ride them to their pages and hop across at transfers.
 */
const SPACING = 2.6;
const DIRS: [number, number][] = [
  [1, 0],
  [0, 1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
];

interface Seg {
  a: [number, number];
  b: [number, number];
  len: number;
}
interface Line {
  fi: number;
  pts: [number, number][];
  sg: Seg[];
  len: number;
  stations: Node[];
}
interface Spot {
  s: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}
interface Train {
  a: Agent;
  L: Line | undefined;
  s: number;
  mode: "dwell" | "ride" | "hop";
  to: Node;
  hop: { from: Node; u: number } | null;
  trail: [number, number][];
  pulse: number;
}

const segs = (pts: [number, number][]): Seg[] =>
  pts.slice(1).map((b, i) => {
    const a = pts[i] as [number, number];
    return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.001 };
  });

function at(L: Line, s0: number): [number, number, number, number] {
  let s = s0;
  for (const g of L.sg) {
    if (s <= g.len || g === L.sg[L.sg.length - 1]) {
      const u = clamp(s / g.len, 0, 1);
      return [
        g.a[0] + (g.b[0] - g.a[0]) * u,
        g.a[1] + (g.b[1] - g.a[1]) * u,
        (g.b[0] - g.a[0]) / g.len,
        (g.b[1] - g.a[1]) / g.len,
      ];
    }
    s -= g.len;
  }
  return [0, 0, 1, 0];
}
function distToLine(L: Line, x: number, y: number) {
  let best = 1e9;
  for (const { a, b, len } of L.sg) {
    const u = clamp(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / (len * len), 0, 1);
    best = Math.min(best, Math.hypot(x - (a[0] + (b[0] - a[0]) * u), y - (a[1] + (b[1] - a[1]) * u)));
  }
  return best;
}

export function lines(stage: Stage): View {
  const ctx = stage.ctx;
  let LINES: Line[] = [];
  let spots = new Map<Node, Spot>();
  let box = { x0: -10, x1: 10, y0: -10, y1: 10 };
  const trains = new Map<string, Train>();
  const spot = (n: Node) => spots.get(n) ?? { s: 0, x: 0, y: 0, tx: 1, ty: 0, nx: 0, ny: 1 };

  function layout() {
    spots = new Map();
    const N = stage.folders.length;
    const sizes = stage.folders.map((_, fi) => stage.nodes.filter((n) => n.folder === fi).length);
    LINES = stage.folders.map((_, fi) => {
      const [dx, dy] = DIRS[fi % 4] as [number, number];
      // Two lines share a direction a little apart; a lone line on its direction runs through the middle.
      const pair = N > 4 && fi % 4 < N - 4;
      const off = pair ? (fi < 4 ? -10 : 10) : 0;
      const ox = -dy * off;
      const oy = dx * off;
      const len = Math.max(40, ((sizes[fi] ?? 1) + 2) * SPACING);
      const straight = len * 0.8;
      const bend = len * 0.1 * Math.SQRT2;
      // The ends turn 45°, away from each other, as a metro map's lines do.
      const turn = (x: number, y: number, sign: number): [number, number] => {
        const c = Math.SQRT1_2;
        return [x * c - y * c * sign, x * c * sign + y * c];
      };
      const [ex, ey] = turn(dx, dy, 1);
      const p1: [number, number] = [ox - (dx * straight) / 2, oy - (dy * straight) / 2];
      const p2: [number, number] = [ox + (dx * straight) / 2, oy + (dy * straight) / 2];
      const pts: [number, number][] = [
        [p1[0] - ex * bend, p1[1] - ey * bend],
        p1,
        p2,
        [p2[0] + ex * bend, p2[1] + ey * bend],
      ];
      const sg = segs(pts);
      return { fi, pts, sg, len: sg.reduce((s, g) => s + g.len, 0), stations: [] };
    });
    for (const L of LINES) {
      const mine = stage.nodes.filter((n) => n.folder === L.fi);
      if (!mine.length) continue;
      // Stations sit evenly along a line; the end inset is chosen so the fewest land on a crossing.
      let best = { cost: Number.POSITIVE_INFINITY, inset: 1.5, sp: SPACING };
      for (let inset = 1.5; inset <= 6; inset += 0.5) {
        const sp = mine.length > 1 ? (L.len - 2 * inset) / (mine.length - 1) : 0;
        let cost = 0;
        for (let k = 0; k < mine.length; k++) {
          const [x, y] = at(L, inset + k * sp);
          for (const M of LINES) if (M !== L && distToLine(M, x, y) < 1.9) cost++;
        }
        if (cost < best.cost) best = { cost, inset, sp };
      }
      // The hub is the line's main interchange, a fifth of the way along: clear of the middle, where lines cross.
      const hub = mine.find((n) => n.hub);
      const rest = mine.filter((n) => n !== hub);
      const hk = Math.floor(rest.length / 5);
      const order = hub ? [...rest.slice(0, hk), hub, ...rest.slice(hk)] : rest;
      order.forEach((n, k) => {
        const s = mine.length > 1 ? best.inset + k * best.sp : L.len / 2;
        const [x, y, tx, ty] = at(L, s);
        // Names go on the side away from the middle of the map.
        let nx = -ty;
        let ny = tx;
        if (nx * x + ny * y < 0) {
          nx = -nx;
          ny = -ny;
        }
        spots.set(n, { s, x, y, tx, ty, nx, ny });
      });
      L.stations = order;
    }
    const xs = LINES.flatMap((L) => L.pts.map((p) => p[0]));
    const ys = LINES.flatMap((L) => L.pts.map((p) => p[1]));
    box = xs.length
      ? { x0: Math.min(...xs) - 6, x1: Math.max(...xs) + 6, y0: Math.min(...ys) - 6, y1: Math.max(...ys) + 6 }
      : box;
    for (const tr of trains.values()) {
      tr.L = LINES[tr.a.at.folder];
      if (tr.mode === "dwell") tr.s = spot(tr.a.at).s;
    }
  }

  function hopPoint(from: Node, to: Node, u: number): [number, number, number, number] {
    const a = spot(from);
    const b = spot(to);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const cx = mx - ((b.y - a.y) / d) * d * 0.15;
    const cy = my + ((b.x - a.x) / d) * d * 0.15;
    const v = 1 - u;
    return [v * v * a.x + 2 * v * u * cx + u * u * b.x, v * v * a.y + 2 * v * u * cy + u * u * b.y, cx, cy];
  }
  const trainPos = (tr: Train): [number, number] => {
    if (tr.mode === "hop" && tr.hop) {
      const [x, y] = hopPoint(tr.hop.from, tr.to, tr.hop.u);
      return [x, y];
    }
    if (!tr.L) return [spot(tr.to).x, spot(tr.to).y];
    const [x, y] = at(tr.L, tr.s);
    return [x, y];
  };
  function finish(tr: Train) {
    tr.mode = "dwell";
    tr.hop = null;
    tr.L = LINES[tr.to.folder];
    tr.s = spot(tr.to).s;
    tr.pulse = stage.T;
    stage.arrived(tr.a);
  }
  function step(tr: Train, dt: number) {
    if (tr.mode === "dwell") return;
    if (tr.mode === "hop" && tr.hop) {
      tr.hop.u += dt / 1.3;
      if (tr.hop.u >= 1) finish(tr);
    } else if (tr.L) {
      const target = spot(tr.to).s;
      const d = target - tr.s;
      const v = Math.min(9, 1.2 + Math.abs(d) * 2.2) * dt;
      const before = tr.s;
      tr.s += Math.sign(d) * Math.min(Math.abs(d), v);
      // Stations it passes through glow for a moment: skimmed, not read.
      for (const n of tr.L.stations) {
        const s = spot(n).s;
        if (n !== tr.to && (s - before) * (s - tr.s) < 0) {
          n.flare = Math.max(n.flare, 0.3);
          n.flareCol = tr.a.rc;
        }
      }
      if (Math.abs(target - tr.s) < 0.01) finish(tr);
    }
    if ((tr.mode as Train["mode"]) !== "dwell") {
      tr.trail.push(trainPos(tr));
      if (tr.trail.length > 16) tr.trail.shift();
    }
  }

  function pathOf(pts: [number, number][]) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i) ctx.lineTo(...stage.S(x, y));
      else ctx.moveTo(...stage.S(x, y));
    });
  }
  function lineAlpha(fi: number) {
    const f = stage.focus;
    if (f) return f.folder === fi ? 1 : [...stage.near].some((m) => m.folder === fi) ? 0.45 : 0.12;
    return stage.isolate < 0 || stage.isolate === fi ? 1 : 0.14;
  }
  const cross = (n: Node) => n.nbrs.some((m) => m.folder !== n.folder);

  return {
    focusZoom: 2.3,
    maxZoom: 9,
    phoneZoom: 1.4,
    bounds: () => box,
    anchor: (n) => [spot(n).x, spot(n).y],
    hit(x, y) {
      let best: Node | null = null;
      let bd = stage.phone ? 24 : 14;
      for (const n of stage.nodes) {
        const p = spot(n);
        const [sx, sy] = stage.S(p.x, p.y);
        const d = Math.hypot(sx - x, sy - y);
        if (d < bd) {
          bd = d;
          best = n;
        }
      }
      return best;
    },
    layout,
    place(a) {
      trains.set(a.id, {
        a,
        L: LINES[a.at.folder],
        s: spot(a.at).s,
        mode: "dwell",
        to: a.at,
        hop: null,
        trail: [],
        pulse: stage.T,
      });
    },
    travel(a, from) {
      const tr = trains.get(a.id) ?? {
        a,
        L: LINES[from.folder],
        s: spot(from).s,
        mode: "dwell" as const,
        to: from,
        hop: null,
        trail: [],
        pulse: 0,
      };
      tr.a = a;
      tr.to = a.at;
      if (from.folder === a.at.folder) {
        tr.mode = "ride";
        tr.L = LINES[from.folder];
      } else {
        tr.mode = "hop";
        tr.hop = { from, u: 0 };
      }
      trains.set(a.id, tr);
    },
    moving: () => [...trains.values()].some((t) => t.mode !== "dwell"),
    frame(dt, t) {
      const live = new Set(stage.agents.map((a) => a.id));
      for (const id of trains.keys()) if (!live.has(id)) trains.delete(id);
      for (const tr of trains.values()) step(tr, dt);
      const z = stage.cam.z;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      // Each line over a casing in the ground colour: where lines cross, the later one cuts through.
      const lw = Math.max(3, 0.95 * z);
      for (const L of LINES) {
        const F = stage.folders[L.fi];
        if (!F) continue;
        const a = lineAlpha(L.fi);
        ctx.strokeStyle = css(GROUND);
        ctx.lineWidth = lw + Math.max(4, 0.9 * z);
        pathOf(L.pts);
        ctx.stroke();
        ctx.strokeStyle = css(mix(SLATE, F.rc, 0.25 + 0.75 * a));
        ctx.lineWidth = lw;
        pathOf(L.pts);
        ctx.stroke();
      }
      const f = stage.focus;
      if (f) {
        ctx.setLineDash([Math.max(4, z * 0.8), Math.max(4, z * 0.7)]);
        ctx.lineWidth = Math.max(2, z * 0.3);
        for (const m of stage.near) {
          const [, , cx, cy] = hopPoint(f, m, 0);
          const a = stage.S(spot(f).x, spot(f).y);
          const b = stage.S(spot(m).x, spot(m).y);
          const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
          g.addColorStop(0, stage.folders[f.folder]?.c ?? "#fff");
          g.addColorStop(1, stage.folders[m.folder]?.c ?? "#fff");
          ctx.strokeStyle = g;
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.quadraticCurveTo(...stage.S(cx, cy), b[0], b[1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      // Stations: rings; the hub a big interchange; a station with a transfer has a white heart.
      const r = Math.max(3.2, 0.62 * z);
      for (const n of stage.nodes) {
        const F = stage.folders[n.folder];
        if (!F) continue;
        const p = spot(n);
        const [x, y] = stage.S(p.x, p.y);
        if (x < -30 || x > stage.vw + 30 || y < -30 || y > stage.vh + 30) continue;
        const a = n.lit;
        const fl = Math.min(1, n.flare);
        const rr = (n.hub ? 1.8 : 1) * r * (n === f ? 1.5 : n === stage.hover ? 1.25 : 1);
        ctx.fillStyle = css(mix(n.hub ? mix([239, 239, 236], SLATE, (1 - a) * 0.9) : GROUND, n.flareCol, fl));
        ctx.strokeStyle = css(mix(SLATE, F.rc, a));
        ctx.lineWidth = Math.max(1.8, 0.36 * z);
        ctx.beginPath();
        ctx.arc(x, y, rr, 0, 7);
        ctx.fill();
        ctx.stroke();
        if (!n.hub && cross(n) && fl < 0.3) {
          ctx.fillStyle = css([239, 239, 236], a);
          ctx.beginPath();
          ctx.arc(x, y, rr * 0.38, 0, 7);
          ctx.fill();
        }
        if (n === f) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, rr + 4, 0, 7);
          ctx.stroke();
        }
      }
      // Line badges at both ends.
      for (const L of LINES) {
        const F = stage.folders[L.fi];
        if (!F) continue;
        ctx.globalAlpha = Math.max(0.25, lineAlpha(L.fi));
        const ends: [[number, number], [number, number]][] = [
          [L.pts[0] as [number, number], L.pts[1] as [number, number]],
          [L.pts[L.pts.length - 1] as [number, number], L.pts[L.pts.length - 2] as [number, number]],
        ];
        for (const [p, q] of ends) {
          const d = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
          const [x, y] = stage.S(p[0] + ((p[0] - q[0]) / d) * 3, p[1] + ((p[1] - q[1]) / d) * 3);
          const br = Math.max(9, 1.7 * z);
          ctx.fillStyle = F.c;
          ctx.beginPath();
          ctx.arc(x, y, br, 0, 7);
          ctx.fill();
          ctx.fillStyle = css(GROUND);
          ctx.font = `700 ${br * 1.1}px "Source Sans 3 Variable", "Source Sans 3", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(F.key, x, y + br * 0.06);
        }
        ctx.globalAlpha = 1;
      }
      // Trains: the agent's face, a streak of its colour behind, a ring while it is at its station.
      for (const tr of trains.values()) {
        const [wx, wy] = trainPos(tr);
        const [x, y] = stage.S(wx, wy);
        const s = clamp(z * 2.1, 15, 30);
        if (tr.trail.length > 1 && tr.mode !== "dwell") {
          for (let i = 1; i < tr.trail.length; i++) {
            ctx.strokeStyle = css(tr.a.rc, (i / tr.trail.length) * 0.8);
            ctx.lineWidth = Math.max(3, z * 0.8) * (i / tr.trail.length);
            ctx.beginPath();
            ctx.moveTo(...stage.S(...(tr.trail[i - 1] as [number, number])));
            ctx.lineTo(...stage.S(...(tr.trail[i] as [number, number])));
            ctx.stroke();
          }
        } else tr.trail.length = 0;
        if (tr.mode === "dwell" && !stage.reduced && !stage.paused) {
          const p = ((t - tr.pulse) % 1.1) / 1.1;
          ctx.strokeStyle = css(tr.a.rc, 1 - p);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, r * 1.4 + p * z * 2.6, 0, 7);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(0,0,0,.4)";
        ctx.beginPath();
        ctx.ellipse(x, y + s * 0.62, s * 0.4, s * 0.12, 0, 0, 7);
        ctx.fill();
        stage.face(x, y - s * 0.05, s, tr.a, tr.mode === "dwell" ? 1 : 0);
        if (z > stage.homeZ * 1.8 || stage.phone) {
          ctx.globalAlpha = 0.92;
          stage.tag(tr.a.name, x, y + s * 0.62 + 12);
          ctx.globalAlpha = 1;
        }
      }
      // Names: hubs always; every station once zoomed in; the focused station and its links on top.
      const showAll = z >= 11;
      ctx.textBaseline = "middle";
      // A name that would sit on one already written is left out (the hubs first, so theirs stay).
      const taken: [number, number][] = [];
      const order = [...stage.nodes].sort((a, b) => Number(b.hub) - Number(a.hub));
      for (const n of order) {
        if (f && (n === f || stage.near.has(n))) continue;
        if (!(n.hub || showAll) || n.lit < 0.5) continue;
        const p = spot(n);
        const [x, y] = stage.S(p.x + p.nx * 1.9, p.y + p.ny * 1.9);
        if (x < -200 || x > stage.vw + 200 || y < -60 || y > stage.vh + 60) continue;
        if (taken.some(([tx, ty]) => Math.abs(tx - x) < 110 && Math.abs(ty - y) < 18)) continue;
        taken.push([x, y]);
        ctx.font = `${n.hub ? 650 : 500} ${n.hub ? 14 : 12}px "Source Sans 3 Variable", "Source Sans 3", system-ui, sans-serif`;
        ctx.fillStyle = n.hub ? "#efefec" : "#c8c8c3";
        ctx.save();
        ctx.translate(x, y);
        if (Math.abs(p.tx) > 0.9) {
          ctx.rotate(p.ny < 0 ? -0.6 : 0.6);
          ctx.textAlign = "left";
        } else ctx.textAlign = p.nx >= 0 ? "left" : "right";
        ctx.shadowColor = css(GROUND);
        ctx.shadowBlur = 4;
        ctx.fillText(n.title, 0, 0);
        ctx.restore();
      }
      if (f)
        stage.focusTags((n) => {
          const p = spot(n);
          return stage.S(p.x, p.y);
        }, 28);
    },
  };
}
