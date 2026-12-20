import { hashOf } from "@agenteschat/client/lib/wiki-scene";
import { type Agent, clamp, css, FONT, mix, type Node, type Rgb, SLATE, type Stage, seeded, type View } from "./core";

/**
 * Shelves: every folder a bookcase, every page a book; a spine is thicker the more linked its page, dustier the longer
 * since anyone saved it. Agents fly to the books they read and write.
 */
const CASE_W = 210;
const PAD = 12;
const SHELF_H = 124;
const CROWN = 48;
const GAPX = 36;
const GAPY = 64;
const DAY = 86_400_000;

interface Book {
  n: Node;
  bw: number;
  bh: number;
  shade: number;
  band: boolean;
  tx: number;
  ty: number;
  bx: number;
  by: number;
  lean: number;
  pull: number;
  cut?: { size: number; room: number; text: string };
}
interface Case {
  fi: number;
  x: number;
  y: number;
  h: number;
  shelves: number;
  books: Book[];
}
interface Reader {
  a: Agent;
  x: number;
  y: number;
  from: [number, number];
  u: number;
  dur: number;
  flying: boolean;
}

export function shelves(stage: Stage): View {
  const ctx = stage.ctx;
  let cases: Case[] = [];
  let books = new Map<Node, Book>();
  let all: Book[] = [];
  let box = { x0: 0, x1: 1, y0: 0, y1: 1 };
  const readers = new Map<string, Reader>();
  const cols = () => (stage.phone ? 2 : Math.min(6, Math.max(1, stage.folders.length)));

  function layout() {
    const old = books;
    books = new Map();
    cases = [];
    const C = cols();
    let rowY = 0;
    let rowH = 0;
    stage.folders.forEach((_, fi) => {
      const mine = stage.nodes.filter((n) => n.folder === fi);
      const list: Book[] = mine.map((n) => {
        const r = seeded(hashOf(n.slug));
        const was = old.get(n);
        const bw = n.hub ? 30 : 12 + Math.min(10, n.nbrs.length * 1.4) + r() * 3;
        return {
          n,
          bw,
          bh: n.hub ? 108 : 74 + r() * 26,
          shade: r(),
          band: r() < 0.6,
          tx: 0,
          ty: 0,
          bx: was?.bx ?? Number.NaN,
          by: was?.by ?? Number.NaN,
          lean: 0,
          pull: was?.pull ?? 0,
        };
      });
      let row = 0;
      let x = PAD;
      const rows: Book[][] = [[]];
      const at: { b: Book; row: number; x: number }[] = [];
      for (const b of list) {
        if (x + b.bw > CASE_W - PAD && x > PAD) {
          row++;
          x = PAD;
          rows.push([]);
        }
        at.push({ b, row, x });
        rows[row]?.push(b);
        x += b.bw + 1;
      }
      const count = rows.length;
      if (fi % C === 0 && fi > 0) {
        rowY += rowH + GAPY;
        rowH = 0;
      }
      const h = CROWN + Math.max(1, count) * SHELF_H + 14;
      const c: Case = { fi, x: (fi % C) * (CASE_W + GAPX), y: rowY, h, shelves: Math.max(1, count), books: list };
      rowH = Math.max(rowH, h);
      for (const { b, row: k, x: lx } of at) {
        b.tx = c.x + lx;
        b.ty = c.y + CROWN + (k + 1) * SHELF_H;
        if (Number.isNaN(b.bx)) {
          b.bx = b.tx;
          b.by = b.ty;
        }
        books.set(b.n, b);
      }
      // The last book of a shelf with room leans on its neighbour.
      for (const shelf of rows) {
        const last = shelf[shelf.length - 1];
        const lx = at.find((p) => p.b === last)?.x ?? 0;
        if (!last || shelf.length < 2) continue;
        const gap = CASE_W - PAD - (lx + last.bw);
        if (gap > 20) last.lean = Math.min(0.3, Math.asin(Math.min(1, (gap - 6) / last.bh)));
      }
      cases.push(c);
    });
    all = [...books.values()];
    const rows = Math.ceil(stage.folders.length / C);
    box = {
      x0: -16,
      x1: Math.min(C, stage.folders.length) * (CASE_W + GAPX) - GAPX + 16,
      y0: -30,
      y1: rowY + (rows ? rowH : 0) + 16,
    };
  }

  const pivot = (b: Book): [number, number] => [b.bx + (b.lean ? b.bh * Math.sin(b.lean) : 0), b.by - b.pull * 18];
  const spot = (n: Node): [number, number] => {
    const b = books.get(n);
    return b ? [b.tx + b.bw / 2 + (b.lean ? b.bh * Math.sin(b.lean) * 0.6 : 0), b.ty - b.bh - 26] : [0, 0];
  };
  function curve(r: Reader, u: number): [number, number] {
    const [ax, ay] = r.from;
    const [bx, by] = spot(r.a.at);
    const d = Math.hypot(bx - ax, by - ay);
    const cx = (ax + bx) / 2;
    const cy = Math.min(ay, by) - 50 - d * 0.12;
    const v = 1 - u;
    return [v * v * ax + 2 * v * u * cx + u * u * bx, v * v * ay + 2 * v * u * cy + u * u * by];
  }

  const SHADE = ctx.createLinearGradient(0, 0, 1, 0);
  SHADE.addColorStop(0, "rgba(255,255,255,.22)");
  SHADE.addColorStop(0.18, "rgba(255,255,255,.05)");
  SHADE.addColorStop(0.7, "rgba(0,0,0,0)");
  SHADE.addColorStop(1, "rgba(0,0,0,.35)");
  function fitTitle(b: Book, size: number, room: number) {
    if (b.cut && b.cut.size === size && b.cut.room === room) return b.cut.text;
    let text = b.n.title;
    if (ctx.measureText(text).width > room) {
      while (text.length > 1 && ctx.measureText(`${text}…`).width > room) text = text.slice(0, -1);
      text = `${text.trimEnd()}…`;
    }
    b.cut = { size, room, text };
    return text;
  }

  function drawCase(c: Case) {
    const F = stage.folders[c.fi];
    if (!F) return;
    const z = stage.cam.z;
    const [x, y] = stage.S(c.x, c.y);
    const w = CASE_W * z;
    const h = c.h * z;
    if (x > stage.vw || y > stage.vh || x + w < 0 || y + h < 0) return;
    const on = stage.focus ? 0.5 : stage.isolate < 0 || stage.isolate === c.fi ? 1 : 0.3;
    const R = w * 0.95;
    const g = ctx.createRadialGradient(x + w / 2, y, 0, x + w / 2, y, R);
    g.addColorStop(0, css(F.rc, 0.14 * on));
    g.addColorStop(1, css(F.rc, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x + w / 2 - R, y - R, 2 * R, 2 * R);
    ctx.fillStyle = "#11141a";
    ctx.strokeStyle = "rgba(255,255,255,.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8 * z);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = FONT(Math.max(11, 16 * z), 650);
    ctx.fillStyle = css(F.rc, 0.35 + 0.65 * on);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w - PAD * z, CROWN * z);
    ctx.clip();
    ctx.fillText(F.name, x + PAD * z, y + CROWN * z * 0.48);
    const nw = ctx.measureText(F.name).width;
    ctx.font = FONT(Math.max(10, 13 * z), 500);
    ctx.fillStyle = "rgba(170,170,165,.8)";
    if (w > nw + 70) ctx.fillText(`${c.books.length}`, x + PAD * z + nw + 8, y + CROWN * z * 0.48 + 1);
    ctx.restore();
    for (let k = 0; k < c.shelves; k++) {
      const by = y + (CROWN + (k + 1) * SHELF_H) * z;
      ctx.fillStyle = "#232833";
      ctx.fillRect(x + 1, by, w - 2, Math.max(2, 7 * z));
      ctx.fillStyle = "rgba(255,255,255,.1)";
      ctx.fillRect(x + 1, by, w - 2, 1);
    }
  }

  function drawBook(b: Book, k: number) {
    const n = b.n;
    const F = stage.folders[n.folder];
    if (!F) return;
    const z = stage.cam.z;
    b.bx += (b.tx - b.bx) * k;
    b.by += (b.ty - b.by) * k;
    const [sx, sy] = stage.S(...pivot(b));
    const w = b.bw * z;
    const h = b.bh * z;
    if (sx > stage.vw + 20 || sx + w < -20 || sy < -20 || sy - h > stage.vh + 20) return;
    const dim = (1 - n.lit) / 0.84;
    const fl = Math.min(1, n.flare);
    let c: Rgb = mix(F.rc, F.rd, 0.12 + b.shade * 0.72);
    // Dust on a page nobody saved for a while.
    const days = n.editedAt ? (Date.now() - n.editedAt) / DAY : 0;
    c = mix(c, [78, 80, 88], clamp((days - 30) / 160, 0, 0.5));
    c = mix(mix(c, n.flareCol, fl * 0.55), SLATE, dim * 0.8);
    ctx.save();
    ctx.translate(sx, sy);
    if (b.lean) ctx.rotate(-b.lean);
    if (b.pull > 0.05) {
      ctx.fillStyle = `rgba(0,0,0,${0.4 * b.pull})`;
      ctx.fillRect(2, -h + 4, w, h);
    }
    ctx.fillStyle = css(c);
    ctx.fillRect(0, -h, w, h);
    ctx.save();
    ctx.scale(w, h);
    ctx.fillStyle = SHADE;
    ctx.fillRect(0, -1, 1, 1);
    ctx.restore();
    if (b.band || n.hub) {
      ctx.fillStyle = `rgba(255,236,190,${0.55 * (1 - dim * 0.7)})`;
      const t = Math.max(1, 1.6 * z);
      ctx.fillRect(0, -h * 0.93, w, t);
      ctx.fillRect(0, -h * 0.09, w, t);
    }
    // The title down the spine once it is wide enough to read.
    const size = Math.min(13, w * 0.52);
    if (size >= 7.5 && h > 40) {
      ctx.rotate(Math.PI / 2);
      ctx.font = FONT(size, n.hub ? 700 : 600);
      const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
      ctx.fillStyle = lum > 0.55 ? "rgba(15,17,21,.9)" : "rgba(244,244,241,.92)";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      const top = h * 0.12;
      ctx.fillText(fitTitle(b, size, h - top - h * 0.12), -h + top, -w / 2 + 0.5);
      ctx.rotate(-Math.PI / 2);
    }
    if (n === stage.focus || n === stage.hover) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.strokeRect(-1, -h - 1, w + 2, h + 2);
    }
    ctx.restore();
  }

  function drawReader(r: Reader) {
    const [x, y] = stage.S(r.x, r.y);
    const z = stage.cam.z;
    const s = clamp(z * 24, 15, 30);
    const b = books.get(r.a.at);
    if (r.flying) {
      ctx.strokeStyle = css(r.a.rc, 0.45);
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let u = r.u; u <= 1.001; u += 0.05) ctx.lineTo(...stage.S(...curve(r, u * u * (3 - 2 * u))));
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (b) {
      // A thin beam down to the book being read or written.
      const [bx, by] = stage.S(...pivot(b));
      const g = ctx.createLinearGradient(x, y, x, by - b.bh * z);
      g.addColorStop(0, css(r.a.rc, 0.5));
      g.addColorStop(1, css(r.a.rc, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.2, y);
      ctx.lineTo(x + s * 0.2, y);
      ctx.lineTo(bx + b.bw * z + 4, by - b.bh * z);
      ctx.lineTo(bx - 4, by - b.bh * z);
      ctx.fill();
    }
    const hover = stage.reduced || stage.paused || r.flying ? 0 : Math.sin(stage.T * 2.4 + r.a.ph) * s * 0.06;
    stage.face(x, y + hover, s, r.a, r.flying ? 0 : 1);
    if (z > 1.4 || stage.phone) {
      ctx.globalAlpha = 0.92;
      stage.tag(r.a.name, x, y - s * 0.5 - 14);
      ctx.globalAlpha = 1;
    }
  }

  return {
    focusZoom: 2.4,
    maxZoom: 6,
    phoneFitWidth: true,
    bounds: () => box,
    anchor: (n) => {
      const b = books.get(n);
      return b ? [b.tx + b.bw / 2, b.ty - b.bh / 2] : [0, 0];
    },
    hit(x, y) {
      const [wx, wy] = stage.W(x, y);
      for (const b of all) {
        const [px, py] = pivot(b);
        const dx = wx - px;
        const dy = wy - py;
        const a = b.lean || 0;
        const lx = dx * Math.cos(a) - dy * Math.sin(a);
        const ly = dx * Math.sin(a) + dy * Math.cos(a);
        if (lx >= 0 && lx <= b.bw && ly <= 0 && ly >= -b.bh) return b.n;
      }
      return null;
    },
    layout,
    place(a) {
      const [x, y] = spot(a.at);
      readers.set(a.id, { a, x, y, from: [x, y], u: 1, dur: 1, flying: false });
    },
    travel(a) {
      const r = readers.get(a.id) ?? { a, x: 0, y: 0, from: [0, 0], u: 1, dur: 1, flying: false };
      r.a = a;
      r.from = [r.x, r.y];
      r.u = 0;
      const [bx, by] = spot(a.at);
      r.dur = clamp(Math.hypot(bx - r.x, by - r.y) / 520, 0.6, 2.2);
      r.flying = true;
      readers.set(a.id, r);
    },
    moving: () => [...readers.values()].some((r) => r.flying) || all.some((b) => Math.abs(b.pull - want(b)) > 0.01),
    frame(dt) {
      const live = new Set(stage.agents.map((a) => a.id));
      for (const id of readers.keys()) if (!live.has(id)) readers.delete(id);
      for (const r of readers.values()) {
        if (!r.flying) {
          [r.x, r.y] = spot(r.a.at);
          continue;
        }
        r.u = Math.min(1, r.u + dt / r.dur);
        [r.x, r.y] = curve(r, r.u * r.u * (3 - 2 * r.u));
        if (r.u >= 1) {
          r.flying = false;
          stage.arrived(r.a);
        }
      }
      const k = stage.reduced ? 1 : 1 - 0.004 ** dt;
      for (const b of all) b.pull += (want(b) - b.pull) * k;
      for (const c of cases) drawCase(c);
      for (const b of all) drawBook(b, k);
      // Strings from the focused book to the books it links to, sagging like thread.
      const f = stage.focus;
      if (f && books.has(f)) {
        const top = (n: Node): [number, number] => {
          const b = books.get(n);
          return b ? stage.S(b.bx + b.bw / 2, b.by - b.bh - b.pull * 18) : [0, 0];
        };
        const [ax, ay] = top(f);
        ctx.lineWidth = 1.6;
        for (const m of stage.near) {
          const [bx, by] = top(m);
          const d = Math.hypot(bx - ax, by - ay);
          const g = ctx.createLinearGradient(ax, ay, bx, by);
          g.addColorStop(0, stage.folders[f.folder]?.c ?? "#fff");
          g.addColorStop(1, stage.folders[m.folder]?.c ?? "#fff");
          ctx.strokeStyle = g;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo((ax + bx) / 2, Math.max(ay, by) + 30 + d * 0.18, bx, by);
          ctx.stroke();
        }
        stage.focusTags(top, 46);
      }
      for (const r of readers.values()) drawReader(r);
    },
  };

  function want(b: Book) {
    return [...readers.values()].some((r) => !r.flying && r.a.at === b.n) ? 1 : b.n === stage.focus ? 0.6 : 0;
  }
}
