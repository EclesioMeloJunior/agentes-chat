import type { SocketFactory } from "@agenteschat/client";

/**
 * An agent's desktop for the stories: the socket `/api/desktop` would be, answering noVNC's handshake (RFB 3.8, no
 * password) and drawing one still picture, the agent's browser on its desktop as the desktops' look has it (ADR 0058
 * §15): maximized, ending 60 px over the screen's foot, where the wallpaper's pale band and the floating dock show.
 */

const SIZE = { width: 1280, height: 900 };
/** Where maximized windows end: the dock floats in the 60 px under them. */
const WINDOW_FOOT = SIZE.height - 60;

function desktop(): Uint8Array {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE.width;
  canvas.height = SIZE.height;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("no canvas");
  const box = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  // The wallpaper's band at the foot, the brand's mark on its left as the real one has it.
  box("#cfe6ff", 0, 0, SIZE.width, SIZE.height);
  box("#2f6fe0", 32, WINDOW_FOOT + 18, 24, 24);
  c.fillStyle = "#24304a";
  c.font = "600 18px sans-serif";
  c.fillText("agentes.chat", 64, WINDOW_FOOT + 36);
  // The browser, maximized: its toolbar with the address, then a site's sign-in.
  box("#ffffff", 0, 0, SIZE.width, WINDOW_FOOT);
  box("#e6e8ee", 0, 0, SIZE.width, 84);
  box("#ffffff", 220, 24, 840, 36);
  c.fillStyle = "#3a4256";
  c.font = "20px sans-serif";
  c.fillText("app.example.com/sign-in", 240, 49);
  c.font = "600 44px sans-serif";
  c.fillText("Sign in to Acme", 440, 290);
  for (const y of [340, 420]) {
    box("#c9cedb", 440, y, 400, 56);
    box("#ffffff", 442, y + 2, 396, 52);
  }
  box("#3f4bd0", 440, 510, 400, 60);
  c.fillStyle = "#ffffff";
  c.font = "600 22px sans-serif";
  c.fillText("Continue", 595, 548);
  // The dock, floating in the middle of the foot: the mark, then Browser, Files and Terminal.
  const dock = { width: 4 * 32 + 3 * 16 + 2 * 8, height: 48 };
  const left = (SIZE.width - dock.width) / 2;
  const top = WINDOW_FOOT + 6;
  c.fillStyle = "rgba(255, 255, 255, 0.88)";
  c.strokeStyle = "rgba(205, 210, 217, 0.9)";
  c.beginPath();
  c.roundRect(left, top, dock.width, dock.height, 16);
  c.fill();
  c.stroke();
  for (const [i, color] of ["#2f6fe0", "#4f8ff7", "#e9a93a", "#1f2128"].entries()) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(left + 8 + i * 48, top + 8, 32, 32, 8);
    c.fill();
  }
  // Browser's mark under it: the active window's app.
  box("#24304a", left + 8 + 48 + 8, top + 43, 16, 2);
  return new Uint8Array(c.getImageData(0, 0, SIZE.width, SIZE.height).data.buffer);
}

const u16 = (n: number) => [n >> 8, n & 0xff];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];

class DesktopSocket extends EventTarget {
  binaryType = "arraybuffer";
  readyState = 0;
  private step = 0;

  constructor() {
    super();
    queueMicrotask(() => {
      this.readyState = 1;
      this.dispatchEvent(new Event("open"));
      this.say(new TextEncoder().encode("RFB 003.008\n"));
    });
  }

  send(data: string | Uint8Array) {
    if (typeof data === "string") return;
    this.step++;
    // Its version, its pick of no password, then whether it shares the screen: each gets the next part of the start.
    if (this.step === 1) this.say([1, 1]);
    else if (this.step === 2) this.say([0, 0, 0, 0]);
    else if (this.step === 3) {
      const pixels = [32, 24, 0, 1, ...u16(255), ...u16(255), ...u16(255), 0, 8, 16, 0, 0, 0];
      this.say([...u16(SIZE.width), ...u16(SIZE.height), ...pixels, ...u32(0)]);
      // One rectangle, raw, the whole screen.
      this.say([0, 0, ...u16(1), ...u16(0), ...u16(0), ...u16(SIZE.width), ...u16(SIZE.height), ...u32(0)]);
      this.say(desktop());
    }
  }

  close() {
    this.readyState = 3;
    queueMicrotask(() => this.dispatchEvent(new CloseEvent("close", { code: 1000, wasClean: true })));
  }

  private say(bytes: ArrayLike<number>) {
    const data = Uint8Array.from(bytes).buffer;
    setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data })), 0);
  }
}

const PAGE = { width: 1280, height: 800 };
let pageJpeg: string | null = null;

/** The agent's browser for the stories: one still page, a sign-in to a made-up ads dashboard, as a base64 JPEG. */
function browserPage(): string {
  if (pageJpeg) return pageJpeg;
  const canvas = document.createElement("canvas");
  canvas.width = PAGE.width;
  canvas.height = PAGE.height;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("no canvas");
  const box = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  box("#f4f5f8", 0, 0, PAGE.width, PAGE.height);
  box("#ffffff", 0, 0, PAGE.width, 64);
  box("#2f6fe0", 32, 20, 24, 24);
  c.fillStyle = "#1d2433";
  c.font = "600 20px sans-serif";
  c.fillText("Acme Ads", 68, 40);
  box("#ffffff", 400, 140, 480, 460);
  c.fillStyle = "#1d2433";
  c.font = "600 32px sans-serif";
  c.fillText("Sign in to Acme Ads", 448, 212);
  c.fillStyle = "#5c6372";
  c.font = "18px sans-serif";
  c.fillText("Email", 448, 268);
  c.fillText("Password", 448, 372);
  for (const y of [282, 386]) {
    box("#c9cedb", 448, y, 384, 52);
    box("#ffffff", 450, y + 2, 380, 48);
  }
  box("#2f6fe0", 448, 480, 384, 56);
  c.fillStyle = "#ffffff";
  c.font = "600 20px sans-serif";
  c.fillText("Continue", 598, 515);
  pageJpeg = canvas.toDataURL("image/jpeg", 0.9).replace(/^data:image\/jpeg;base64,/, "");
  return pageJpeg;
}

type Pushes = ReturnType<SocketFactory> & { push: (frame: unknown) => void };

/** The app's socket, answering each watch of an agent's browser with its page, as the server sends its newest one. */
function answerWatches(socket: Pushes): Pushes {
  const send = socket.send.bind(socket);
  let seq = 0;
  socket.send = (data: Parameters<typeof send>[0]) => {
    send(data);
    if (typeof data !== "string") return;
    let frame: { type?: unknown; agentId?: unknown } | null = null;
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    if (frame?.type !== "browser.watch" || typeof frame.agentId !== "string") return;
    const agentId = frame.agentId;
    setTimeout(() =>
      socket.push({
        type: "browser.frame",
        agentId,
        seq: ++seq,
        data: browserPage(),
        metadata: {
          deviceWidth: PAGE.width,
          deviceHeight: PAGE.height,
          url: "https://ads.example.com/sign-in",
          title: "Sign in · Acme Ads",
        },
      }),
    );
  };
  return socket;
}

/**
 * `rest`, with every socket to an agent's desktop answered by the still one, and every watch of an agent's browser on
 * the app's socket by its still page.
 */
export const withAgentScreen =
  (rest: SocketFactory): SocketFactory =>
  (url, protocols) => {
    if (url.includes("/api/desktop?")) return new DesktopSocket() as unknown as ReturnType<SocketFactory>;
    const socket = rest(url, protocols);
    return url.includes("/api/ws") && "push" in socket ? answerWatches(socket as Pushes) : socket;
  };
