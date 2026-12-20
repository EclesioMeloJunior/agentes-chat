import { hashOf } from "@agenteschat/client/lib/wiki-scene";
import { type Agent, clamp, css, mix, type Node, type Rgb, SLATE, type Stage, seeded, type View, WHITE } from "./core";

/** Town: every folder a district, every page a building (taller = more linked); agents walk the streets to their pages. */
const GAP = 1;
const ZS = 0.78;

interface Building {
  n: Node;
  lx: number;
  ly: number;
  fp: number;
  h0: number;
  h: number;
  shown: number;
  win: [Path2D, Path2D];
  winAll: Path2D;
  hex: [number, number][] | null;
}
interface Walker {
  a: Agent;
  x: number;
  y: number;
  path: [number, number][];
  walking: boolean;
}

export function town(stage: Stage): View {
  const ctx = stage.ctx;
  const P = (gx: number, gy: number, z = 0) => stage.S(gx - gy, (gx + gy) * 0.5 - z * ZS);
  let builds: Building[] = [];
  let byNode = new Map<Node, Building>();
  let parks: { x: number; y: number; fi: number }[] = [];
  let districts: { ox: number; oy: number; side: number }[] = [];
  let width = 1;
  let depth = 1;
  let tallest = 3;
  const walkers = new Map<string, Walker>();
  const sparks: { b: Building; x: number; y: number; z: number; v: number; life: number; col: string }[] = [];

  const door = (b: Building): [number, number] => [b.lx + 0.5, b.ly + 1];
  const buildingOf = (n: Node) => byNode.get(n);

  function layout() {
    builds = [];
    parks = [];
    districts = [];
    const cols = Math.max(1, Math.ceil(Math.sqrt(stage.folders.length)));
    let ox = 0;
    let oy = 0;
    let rowDepth = 0;
    width = 1;
    stage.folders.forEach((_, fi) => {
      const mine = stage.nodes
        .filter((n) => n.folder === fi)
        .sort((a, b) => Number(b.hub) - Number(a.hub) || b.nbrs.length - a.nbrs.length || a.slug.localeCompare(b.slug));
      const side = Math.max(3, Math.ceil(Math.sqrt(mine.length / 0.8)));
      if (fi > 0 && fi % cols === 0) {
        ox = 0;
        oy += rowDepth + GAP;
        rowDepth = 0;
      }
      districts.push({ ox, oy, side });
      const rnd = seeded(hashOf(stage.folders[fi]?.name ?? String(fi)));
      const c = (side - 1) / 2;
      const lots: { i: number; j: number; d: number }[] = [];
      for (let i = 0; i < side; i++)
        for (let j = 0; j < side; j++) lots.push({ i, j, d: Math.hypot(i - c, j - c) + rnd() * 0.6 });
      lots.sort((a, b) => a.d - b.d);
      mine.forEach((n, k) => {
        const lot = lots[k];
        if (!lot) return;
        const r = seeded(hashOf(n.slug));
        const h0 = (n.hub ? 1.5 : 0.35) + Math.sqrt(n.nbrs.length) * 0.38 + r() * 0.3;
        // Windows on the unit square of a wall, drawn through each wall's own transform.
        const floors = Math.max(1, Math.round(h0 / 0.3));
        const lit: [Path2D, Path2D] = [new Path2D(), new Path2D()];
        const all = new Path2D();
        for (let f = 0; f < floors; f++)
          for (let col = 0; col < 2; col++) {
            const rect: [number, number, number, number] = [0.17 + col * 0.4, (f + 0.32) / floors, 0.24, 0.42 / floors];
            all.rect(...rect);
            for (let w = 0; w < 2; w++) if (r() < 0.5) lit[w as 0 | 1].rect(...rect);
          }
        builds.push({
          n,
          lx: ox + lot.i,
          ly: oy + lot.j,
          fp: n.hub ? 0.74 : 0.5 + r() * 0.12,
          h0,
          h: h0,
          shown: h0,
          win: lit,
          winAll: all,
          hex: null,
        });
      });
      for (const L of lots.slice(mine.length)) parks.push({ x: ox + L.i, y: oy + L.j, fi });
      ox += side + GAP;
      width = Math.max(width, ox - GAP);
      rowDepth = Math.max(rowDepth, side);
    });
    depth = oy + rowDepth;
    tallest = Math.max(3, ...builds.map((b) => b.h0 + 1));
    byNode = new Map(builds.map((b) => [b.n, b]));
    builds.sort((a, b) => a.lx + a.ly - (b.lx + b.ly));
    parks.sort((a, b) => a.x + a.y - (b.x + b.y));
    for (const w of walkers.values()) {
      const b = buildingOf(w.a.at);
      if (b && !w.walking) [w.x, w.y] = door(b);
    }
  }

  function poly(pts: [number, number][]) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
  const quad = (x: number, y: number, w: number, h: number) =>
    poly([P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)]);
  function wall(path: Path2D, o: [number, number], a: [number, number], b: [number, number]) {
    const d = stage.dpr;
    ctx.setTransform(d * (a[0] - o[0]), d * (a[1] - o[1]), d * (b[0] - o[0]), d * (b[1] - o[1]), d * o[0], d * o[1]);
    ctx.fill(path);
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  const inside = (pts: [number, number][], x: number, y: number) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i] as [number, number];
      const [xj, yj] = pts[j] as [number, number];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };

  function drawBuilding(b: Building, t: number) {
    const n = b.n;
    const F = stage.folders[n.folder];
    if (!F) return;
    const s = b.fp;
    const x0 = b.lx + (1 - s) / 2;
    const y0 = b.ly + (1 - s) / 2;
    const x1 = x0 + s;
    const y1 = y0 + s;
    b.shown += (b.h - b.shown) * (stage.reduced ? 1 : 0.08);
    const h = b.shown;
    const dim = (1 - n.lit) / 0.84;
    const fl = Math.min(1, n.flare);
    const toDim = (c: Rgb) => mix(c, SLATE, dim * 0.75);
    const L: [number, number][] = [P(x0, y1), P(x1, y1), P(x1, y1, h), P(x0, y1, h)];
    const R: [number, number][] = [P(x1, y1), P(x1, y0), P(x1, y0, h), P(x1, y1, h)];
    const Tp: [number, number][] = [P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)];
    b.hex = [Tp[0], Tp[1], R[1], R[0], L[0], Tp[3]] as [number, number][];
    if (b.hex.every(([x, y]) => x < -40 || x > stage.vw + 40 || y < -40 || y > stage.vh + 40)) return;
    ctx.fillStyle = css(toDim(mix(SLATE, F.rd, 0.32)));
    poly(L);
    ctx.fill();
    ctx.fillStyle = css(toDim(mix([18, 20, 26], F.rd, 0.22)));
    poly(R);
    ctx.fill();
    ctx.fillStyle = css(toDim(mix(mix([36, 40, 50], F.rc, 0.45), n.flareCol, fl * 0.6)));
    poly(Tp);
    ctx.fill();
    // Windows in the folder's light; an agent at work lights every window in its own colour.
    const l0 = L[0] as [number, number];
    const l1 = L[1] as [number, number];
    if (Math.abs(l1[0] - l0[0]) > 5) {
      ctx.fillStyle = css(mix(mix(F.rc, [255, 236, 200], 0.45), SLATE, dim * 0.85), 0.75 - dim * 0.4);
      wall(b.win[0], l0, l1, L[3] as [number, number]);
      wall(b.win[1], R[0] as [number, number], R[1] as [number, number], R[3] as [number, number]);
      if (fl > 0.02) {
        ctx.fillStyle = css(mix(n.flareCol, WHITE, 0.35), fl);
        wall(b.winAll, l0, l1, L[3] as [number, number]);
        wall(b.winAll, R[0] as [number, number], R[1] as [number, number], R[3] as [number, number]);
      }
    }
    const hot = n === stage.focus || n === stage.hover;
    ctx.strokeStyle = hot ? "#fff" : css(toDim(F.rc), 0.55 + fl * 0.45);
    ctx.lineWidth = hot ? 2 : 1;
    poly(Tp);
    ctx.stroke();
    if (n.hub) {
      const [cx, cy] = P(x0 + s / 2, y0 + s / 2, h);
      const top = P(x0 + s / 2, y0 + s / 2, h + 0.9);
      ctx.strokeStyle = css(toDim([200, 204, 214]), 0.8);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();
      const on = stage.reduced || (t * 1.2 + n.folder) % 2 < 1.2;
      ctx.fillStyle = css(F.rc, on ? 1 - dim * 0.7 : 0.25);
      ctx.beginPath();
      ctx.arc(top[0], top[1], Math.max(2, stage.cam.z * 0.06), 0, 7);
      ctx.fill();
    }
  }

  function drawPark(p: { x: number; y: number; fi: number }) {
    const r = stage.cam.z * 0.13;
    if (r < 1) return;
    for (const [dx, dy] of [
      [0.3, 0.35],
      [0.68, 0.3],
      [0.5, 0.7],
    ] as const) {
      const [x, y] = P(p.x + dx, p.y + dy);
      if (x < -20 || x > stage.vw + 20 || y < -20 || y > stage.vh + 20) continue;
      ctx.fillStyle = "rgba(0,0,0,.35)";
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.5, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = stage.isolate < 0 || stage.isolate === p.fi ? "#2f6b4c" : "#1f2a26";
      ctx.beginPath();
      ctx.arc(x, y - r * 1.3, r, 0, 7);
      ctx.fill();
    }
  }

  function drawWalker(w: Walker, t: number) {
    const [x, y] = P(w.x, w.y);
    const s = clamp(stage.cam.z * 0.55, 15, 30);
    const moving = w.walking && !stage.paused && !stage.reduced;
    const bob = moving ? Math.abs(Math.sin(t * 11 + w.a.ph)) * s * 0.18 : 0;
    ctx.fillStyle = css(w.a.rc, 0.35);
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.7, s * 0.3, 0, 0, 7);
    ctx.fill();
    stage.face(x, y - s * 0.62 - bob, s, w.a, w.walking ? 0 : -1);
    if (!w.walking) {
      // A small bubble: lines of text while reading, a pen stroke after an edit.
      const bx = x + s * 0.55;
      const by = y - s * 1.35;
      const r = s * 0.32;
      ctx.fillStyle = "rgba(18,20,25,.9)";
      ctx.strokeStyle = css(w.a.rc);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#efefec";
      ctx.lineCap = "round";
      ctx.beginPath();
      if (w.a.verb === "read")
        for (const k of [-1, 0, 1]) {
          ctx.moveTo(bx - r * 0.45, by + k * r * 0.32);
          ctx.lineTo(bx + r * (k ? 0.45 : 0.2), by + k * r * 0.32);
        }
      else {
        const p = stage.reduced ? 1 : (t * 1.6) % 1;
        ctx.moveTo(bx - r * 0.45, by + r * 0.4);
        ctx.lineTo(bx - r * 0.45 + r * 0.9 * p, by + r * 0.4 - r * 0.8 * p);
      }
      ctx.stroke();
      ctx.lineCap = "butt";
    }
    if (stage.cam.z > stage.homeZ * 1.6 || stage.hover === w.a.at || stage.phone) {
      ctx.globalAlpha = 0.9;
      stage.tag(w.a.name, x, y + s * 0.45 + 12);
      ctx.globalAlpha = 1;
    }
  }

  function step(w: Walker, dt: number) {
    if (!w.walking) return;
    let left = dt * 4;
    while (w.path.length && left > 0) {
      const [px, py] = w.path[0] as [number, number];
      const dx = px - w.x;
      const dy = py - w.y;
      const d = Math.hypot(dx, dy);
      if (d <= left) {
        w.x = px;
        w.y = py;
        w.path.shift();
        left -= d;
      } else {
        w.x += (dx / d) * left;
        w.y += (dy / d) * left;
        left = 0;
      }
    }
    if (w.path.length) return;
    w.walking = false;
    stage.arrived(w.a);
    const b = buildingOf(w.a.at);
    if (b && w.a.verb === "edited") {
      b.h = Math.min(b.h + 0.12, b.h0 + 1);
      if (!stage.reduced)
        for (let k = 0; k < 10; k++)
          sparks.push({
            b,
            x: Math.random(),
            y: Math.random(),
            z: 0,
            v: 0.8 + Math.random() * 0.9,
            life: 1,
            col: css(w.a.rc),
          });
    }
  }

  return {
    focusZoom: 2,
    maxZoom: 9,
    phoneZoom: 1.3,
    bounds: () => ({ x0: -depth - 1, x1: width + 1, y0: -tallest * ZS - 1, y1: (width + depth) / 2 + 1 }),
    anchor: (n) => {
      const b = buildingOf(n);
      return b ? [b.lx + 0.5 - (b.ly + 0.5), (b.lx + b.ly + 1) / 2 - b.shown * ZS * 0.5] : [0, 0];
    },
    hit(x, y) {
      let best: Node | null = null;
      for (const b of builds) if (b.hex && inside(b.hex, x, y)) best = b.n; // the last drawn is in front
      return best;
    },
    layout,
    place(a) {
      const b = buildingOf(a.at);
      const [x, y] = b ? door(b) : [0, 0];
      walkers.set(a.id, { a, x, y, path: [], walking: false });
    },
    travel(a, from) {
      const w = walkers.get(a.id) ?? { a, x: 0, y: 0, path: [], walking: false };
      w.a = a;
      const start = buildingOf(from);
      if (start && !w.walking) [w.x, w.y] = door(start);
      const b = buildingOf(a.at);
      if (!b) return;
      // Streets run on whole grid lines: along the current street to a crossing, then two straight legs.
      const [tx, ty] = door(b);
      const ix = Math.round(w.x);
      w.path = [
        [ix, w.y],
        [ix, ty],
        [tx, ty],
      ];
      w.walking = true;
      walkers.set(a.id, w);
    },
    moving: () => [...walkers.values()].some((w) => w.walking) || sparks.length > 0,
    frame(dt, t) {
      const live = new Set(stage.agents.map((a) => a.id));
      for (const id of walkers.keys()) if (!live.has(id)) walkers.delete(id);
      for (const w of walkers.values()) step(w, dt);
      const W = width;
      const H = depth;
      ctx.fillStyle = "#11141a";
      quad(-0.4, -0.4, W + 0.8, H + 0.8);
      ctx.fill();
      districts.forEach((d, fi) => {
        const F = stage.folders[fi];
        if (!F) return;
        const on = stage.isolate < 0 || stage.isolate === fi;
        ctx.fillStyle = css(F.rc, on ? 0.07 : 0.02);
        ctx.strokeStyle = css(F.rc, on ? 0.3 : 0.08);
        ctx.lineWidth = 1;
        quad(d.ox - 0.08, d.oy - 0.08, d.side + 0.16, d.side + 0.16);
        ctx.fill();
        ctx.stroke();
      });
      for (const w of walkers.values()) {
        if (!w.walking || !w.path.length) continue;
        ctx.strokeStyle = css(w.a.rc, 0.5);
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(...P(w.x, w.y));
        for (const [px, py] of w.path) ctx.lineTo(...P(px, py));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Back to front: parks and buildings by their place, agents among them.
      const people = [...walkers.values()].sort((a, b) => a.x + a.y - (b.x + b.y));
      let pi = 0;
      let wi = 0;
      for (const b of builds) {
        const d = b.lx + b.ly + 0.5;
        while (pi < parks.length && (parks[pi] as { x: number; y: number }).x + (parks[pi]?.y ?? 0) + 0.5 <= d)
          drawPark(parks[pi++] as { x: number; y: number; fi: number });
        while (wi < people.length && (people[wi] as Walker).x + (people[wi] as Walker).y <= d)
          drawWalker(people[wi++] as Walker, t);
        drawBuilding(b, t);
      }
      while (pi < parks.length) drawPark(parks[pi++] as { x: number; y: number; fi: number });
      while (wi < people.length) drawWalker(people[wi++] as Walker, t);
      // Agents behind a building still show through, faintly.
      ctx.globalAlpha = 0.35;
      for (const w of people) drawWalker(w, t);
      ctx.globalAlpha = 1;
      if (!stage.focus)
        districts.forEach((d, fi) => {
          const F = stage.folders[fi];
          const hub = builds.find((b) => b.n.folder === fi && b.n.hub);
          if (!F) return;
          const [x, y] = hub
            ? P(hub.lx + 0.5, hub.ly + 0.5, hub.shown + 1.6)
            : P(d.ox + d.side / 2, d.oy + d.side / 2, 1);
          ctx.globalAlpha = stage.isolate < 0 || stage.isolate === fi ? 1 : 0.4;
          stage.tag(F.name, x, y, { dot: F.c, color: "#efefec" });
          ctx.globalAlpha = 1;
        });
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (!s) continue;
        s.z += s.v * dt;
        s.life -= dt * 0.9;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        const b = s.b;
        const [x, y] = P(b.lx + (1 - b.fp) / 2 + s.x * b.fp, b.ly + (1 - b.fp) / 2 + s.y * b.fp, b.shown + s.z);
        ctx.fillStyle = s.col;
        ctx.globalAlpha = s.life;
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        ctx.globalAlpha = 1;
      }
      // The focused page's links: light bridges from roof to roof.
      const f = stage.focus;
      const fb = f && buildingOf(f);
      if (f && fb) {
        const top = (n: Node): [number, number] => {
          const b = buildingOf(n);
          return b ? P(b.lx + 0.5, b.ly + 0.5, b.shown) : [0, 0];
        };
        const [ax, ay] = top(f);
        ctx.lineWidth = 2;
        for (const m of stage.near) {
          const [bx, by] = top(m);
          const d = Math.hypot(bx - ax, by - ay);
          const g = ctx.createLinearGradient(ax, ay, bx, by);
          g.addColorStop(0, stage.folders[f.folder]?.c ?? "#fff");
          g.addColorStop(1, stage.folders[m.folder]?.c ?? "#fff");
          ctx.strokeStyle = g;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo((ax + bx) / 2, Math.min(ay, by) - d * 0.35, bx, by);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        stage.focusTags(top);
      }
    },
  };
}
