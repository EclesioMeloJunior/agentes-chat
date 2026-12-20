import { type DesktopMode, type DesktopViewState, desktopMode, desktopStatusState } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { CURSOR_CELLS, cursorCells } from "@agenteschat/client/lib/pixel-cursor";
import { BUTTON, PointerLine, SCREEN_ROW_KEYS, type ScreenRowKey } from "@agenteschat/client/lib/screen-input";
import {
  clamp,
  controlScale,
  cursorGain,
  DEFAULT_DESKTOP,
  fitScale,
  followCursor,
  lookAt,
  type Point,
  type Size,
  toDesktop,
} from "@agenteschat/client/lib/screen-view";
import { type SurfaceView, type ViewApi, viewSocketProtocols } from "@agenteschat/client/lib/surface-view";
import { Trackpad } from "@agenteschat/client/lib/trackpad";
import { Button, type IconName, Input, Locked } from "@agenteschat/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type FormEvent,
  type PointerEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Cover } from "@/components/browser/Cover";
import { SocketFactoryContext } from "@/realtime/context";
import { type ScreenEvent, ScreenSession } from "@/screen/session";

/** How often the page asks what the screen's state is: who is in control, whether it still shows. */
const STATUS_MS = 5_000;

const ARROWS: Partial<Record<ScreenRowKey, IconName>> = {
  ArrowLeft: "chevronLeft",
  ArrowUp: "chevronUp",
  ArrowDown: "chevronDown",
  ArrowRight: "chevronRight",
};

const CELLS = cursorCells();

/** The person's own pointer over the agent's screen: the phone app's pixel arrow, its tip where a click lands. */
function PixelCursor() {
  return (
    <svg
      className="sv-cursor__art"
      viewBox={`0 0 ${CURSOR_CELLS.width} ${CURSOR_CELLS.height}`}
      aria-hidden="true"
      focusable="false"
    >
      {CELLS.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1.02} height={1.02} data-tone={c.tone} />
      ))}
    </svg>
  );
}

/**
 * An agent's screen on a page of its own (ADR 0187 §12): the live picture, read only, and "Take control", which
 * swaps in the phone app's trackpad (ADR 0098): a finger on the pad moves a drawn cursor, a tap clicks, a hold drags,
 * two fingers scroll, the view follows the cursor, with a row of the keys a phone keyboard lacks and a field whose
 * text is typed there. The stream is the app's own, opened as the linked person with the page's secret.
 */
export function ScreenView({
  api,
  session,
  view,
  onView,
  onError,
}: {
  api: ViewApi;
  session: string;
  view: SurfaceView;
  /** The page's session changed (it took control: it closes sooner). */
  onView: (view: SurfaceView) => void;
  onError: (error: unknown) => void;
}) {
  const { t } = useTranslation();
  const createSocket = useContext(SocketFactoryContext);
  const g = agentGrammar(view.agentName ?? "");
  const agentId = view.agentId ?? "";
  const status = useQuery({
    queryKey: ["surface-view", "data", "screen"],
    queryFn: api.screen,
    refetchInterval: STATUS_MS,
    retry: false,
  });
  const statusError = status.error;
  useEffect(() => {
    if (statusError) onError(statusError);
  }, [statusError, onError]);
  const seen = status.data;
  // Control the person holds from the app is not this page's until they take it here: the server opens no control
  // stream for it before that.
  const mode: DesktopMode = seen && view.control ? desktopMode(seen.status, seen.me) : "watch";
  const blocked = seen ? desktopStatusState(seen.status, seen.me) : null;

  const box = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const cursorEl = useRef<HTMLDivElement>(null);
  const padEl = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<ScreenSession | null>(null);
  const [shown, setShown] = useState<DesktopViewState>("connecting");
  const [gaveUp, setGaveUp] = useState(false);
  /** The mode noVNC's session took: input goes only once it is control. */
  const [live, setLive] = useState<DesktopMode | null>(null);
  const refetchStatus = status.refetch;

  // The camera over the desktop and the cursor on it, in the desktop's own pixels: written straight to the page,
  // never through a render, since a finger moves them many times a second.
  const cam = useRef({
    desk: DEFAULT_DESKTOP as Size,
    box: { width: 0, height: 0 } as Size,
    s: 1,
    at: { x: 0, y: 0 } as Point,
    cursor: { x: DEFAULT_DESKTOP.width / 2, y: DEFAULT_DESKTOP.height / 2 } as Point,
  });
  const controlling = mode === "control";
  const paint = useCallback(() => {
    const c = cam.current;
    if (target.current) {
      target.current.style.width = `${c.desk.width}px`;
      target.current.style.height = `${c.desk.height}px`;
      target.current.style.transform = `scale(${c.s}) translate(${-c.at.x}px, ${-c.at.y}px)`;
    }
    if (cursorEl.current) {
      const x = (c.cursor.x - c.at.x) * c.s;
      const y = (c.cursor.y - c.at.y) * c.s;
      cursorEl.current.style.transform = `translate(${x}px, ${y}px)`;
    }
  }, []);
  /** The view for the mode: the whole screen while watching, close on the cursor in control. */
  const frame = useCallback(() => {
    const c = cam.current;
    if (c.box.width === 0 || c.box.height === 0) return;
    c.s = controlling ? controlScale(c.box, c.desk) : fitScale(c.box, c.desk);
    c.at = lookAt(controlling ? c.cursor : { x: c.desk.width / 2, y: c.desk.height / 2 }, c.s, c.box, c.desk);
    paint();
  }, [controlling, paint]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      cam.current.box = { width: el.clientWidth, height: el.clientHeight };
      frame();
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [frame]);

  const events = useRef<(event: ScreenEvent) => void>(() => {});
  events.current = (event) => {
    if (event.type === "view") setShown(event.state);
    else if (event.type === "session") setLive(event.mode);
    else if (event.type === "changed") void refetchStatus();
    else if (event.type === "why") setGaveUp(event.gaveUp);
    else if (event.type === "size") {
      const c = cam.current;
      c.desk = { width: event.width, height: event.height };
      c.cursor = { x: clamp(c.cursor.x, 0, event.width), y: clamp(c.cursor.y, 0, event.height) };
      frame();
    }
  };
  useEffect(() => {
    const el = target.current;
    if (!el || !agentId) return;
    let made: ScreenSession | null = null;
    let left = false;
    // noVNC waits on a test H.264 frame as it loads, which may never end in a chat app's own browser on Android; the
    // agents' desktops never send H.264, and with no `VideoDecoder` the check answers at once (`src/screen/main.ts`).
    Reflect.deleteProperty(window, "VideoDecoder");
    void import("@novnc/novnc").then(({ default: RFB }) => {
      if (left) return;
      made = new ScreenSession(
        el,
        { orgId: view.orgId, agentId, base: window.location },
        {
          createRfb: (into, channel) => new RFB(into, channel, { shared: true }),
          // The page's secret goes as a subprotocol: a browser's socket sends no header of its own.
          createSocket: (url) => createSocket(url, viewSocketProtocols(session)) as unknown as WebSocket,
          post: (event) => events.current(event),
        },
      );
      setScreen(made);
    });
    return () => {
      left = true;
      made?.set({ connect: false, mode: "watch" });
    };
  }, [agentId, session, view.orgId, createSocket]);
  useEffect(() => {
    if (!screen || !seen) return;
    screen.set({ connect: blocked === null, mode });
  }, [screen, seen, blocked, mode]);

  const line = useMemo(() => new PointerLine((x, y, buttons) => screen?.pointer(x, y, buttons)), [screen]);
  useEffect(() => () => line.stop(), [line]);
  const pad = useMemo(
    () =>
      new Trackpad({
        move(dx, dy, speed) {
          const c = cam.current;
          const gain = cursorGain(speed, c.s);
          c.cursor = {
            x: clamp(c.cursor.x + dx * gain, 0, c.desk.width),
            y: clamp(c.cursor.y + dy * gain, 0, c.desk.height),
          };
          c.at = followCursor(c.at, c.s, c.cursor, c.box, c.desk);
          line.move(c.cursor.x, c.cursor.y);
          paint();
        },
        act(act) {
          const { x, y } = cam.current.cursor;
          if (act === "click") line.click(x, y);
          else line.press(x, y, act === "press" ? BUTTON.left : BUTTON.none);
        },
        wheel(notch) {
          const { x, y } = cam.current.cursor;
          line.click(x, y, notch > 0 ? BUTTON.wheelDown : BUTTON.wheelUp);
        },
      }),
    [line, paint],
  );
  const touch = (how: "down" | "move" | "up" | "cancel") => (e: PointerEvent<HTMLDivElement>) => {
    if (how === "down") e.currentTarget.setPointerCapture?.(e.pointerId);
    if (how === "down" || how === "move") pad[how](e.pointerId, e.clientX, e.clientY, e.timeStamp);
    else pad[how](e.pointerId, e.timeStamp);
    if (padEl.current) padEl.current.dataset.pressed = String(pad.state.pressed);
  };
  /** A touch on the picture itself puts the cursor there, without a click. */
  const point = (e: PointerEvent<HTMLDivElement>) => {
    if (!controlling) return;
    const c = cam.current;
    const rect = e.currentTarget.getBoundingClientRect();
    c.cursor = toDesktop({ x: e.clientX - rect.left, y: e.clientY - rect.top }, c.at, c.s, c.desk);
    line.move(c.cursor.x, c.cursor.y);
    paint();
  };

  const take = useMutation({
    mutationFn: api.takeover,
    meta: { silent: true },
    onSuccess: (taken) => {
      onView(taken.view);
      void refetchStatus();
    },
    onError,
  });
  const back = useMutation({
    mutationFn: api.done,
    meta: { silent: true },
    onSuccess: () => void refetchStatus(),
    onError,
  });
  const [text, setText] = useState("");
  const [pasteFailed, setPasteFailed] = useState(false);
  const send = (e: FormEvent) => {
    e.preventDefault();
    // An empty field sends the Return a phone keyboard would.
    if (text) screen?.type(text);
    else screen?.key("Enter");
    setText("");
  };
  const paste = async () => {
    try {
      const copied = await navigator.clipboard.readText();
      setPasteFailed(false);
      if (copied) screen?.type(copied);
    } catch {
      // A chat app's browser may refuse to read the clipboard: the field takes a paste of its own.
      setPasteFailed(true);
    }
  };

  const retry = () => {
    setGaveUp(false);
    screen?.retry();
  };
  const again = (
    <Button size="sm" onClick={retry}>
      {t("desktop.retry")}
    </Button>
  );
  const state: DesktopViewState = blocked ?? shown;
  const failure = take.error ?? back.error;
  const switching = take.isPending || (controlling && live === "watch") || back.isPending;
  const cover =
    state === "live" ? (
      switching ? (
        <Cover color="sky" clear spinner text={t(back.isPending ? "desktop.returning" : "desktop.taking", g)} />
      ) : null
    ) : state === "connecting" && !gaveUp ? (
      <Cover color="sky" sky spinner text={t("agentComputer.state.opening", g)} />
    ) : state === "hidden" ? (
      <Cover color="sky" icon="eyeOff" text={t("browser.inCard.hiddenHelp", g)} />
    ) : state === "held" ? (
      <Cover
        color="sky"
        icon="pause"
        text={t("agentComputer.state.held", g)}
        help={t("agentComputer.state.heldHelp")}
      />
    ) : state === "forbidden" ? (
      <Cover color="sky" icon="lock" text={t("devices.screen.forbidden")} />
    ) : state === "busy" ? (
      <Cover color="sky" spinner text={t("desktop.state.busy")} />
    ) : state === "ended" ? (
      <Cover color="sky" icon="dash" text={t("desktop.state.ended")} action={again} />
    ) : (
      <Cover color="sky" icon="alert" text={t("desktop.open.gaveUp", g)} action={again} />
    );
  const mayTake = state === "live" && !controlling && seen?.status.canControl === true && !seen.status.held;

  return (
    <div className="sv-screen" data-mode={mode}>
      <div className="sv-stage" ref={box} onPointerDown={point}>
        <div className="sv-stage__desk" ref={target} />
        {controlling && (
          <div className="sv-cursor" ref={cursorEl}>
            <PixelCursor />
          </div>
        )}
        {cover}
      </div>
      {failure != null && (
        <p className="sv-error" role="alert">
          {errorText(t, failure)}
        </p>
      )}
      {mayTake && (
        <Button variant="primary" size="lg" block icon="pointer" loading={take.isPending} onClick={() => take.mutate()}>
          {t("desktop.takeover")}
        </Button>
      )}
      {controlling && (
        <Locked when={back.isPending}>
          <div className="sv-keys" role="toolbar" aria-label={t("desktop.keyboard.label")}>
            {SCREEN_ROW_KEYS.map((key) =>
              ARROWS[key] ? (
                <Button
                  key={key}
                  icon={ARROWS[key]}
                  iconOnly
                  aria-label={t(`browser.live.keys.${key}`)}
                  onClick={() => screen?.key(key)}
                />
              ) : (
                <Button key={key} className="sv-key" onClick={() => screen?.key(key)}>
                  {t(`browser.live.keys.${key}`)}
                </Button>
              ),
            )}
            <Button className="sv-key" onClick={() => void paste()}>
              {t("browser.inCard.paste")}
            </Button>
          </div>
          {pasteFailed && (
            <p className="sv-error" role="status">
              {t("surface.view.screen.pasteFailed")}
            </p>
          )}
          <form className="sv-type" onSubmit={send}>
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("desktop.keyboard.field", g)}
              aria-label={t("desktop.keyboard.field", g)}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="send"
            />
            <Button type="submit" icon="send" iconOnly aria-label={t("browser.live.send")} />
          </form>
          <div
            className="sv-pad"
            ref={padEl}
            role="application"
            aria-label={t("agentComputer.phone.trackpad")}
            aria-describedby="sv-pad-hint"
            onPointerDown={touch("down")}
            onPointerMove={touch("move")}
            onPointerUp={touch("up")}
            onPointerCancel={touch("cancel")}
          />
          <p className="sv-hint" id="sv-pad-hint">
            {t("surface.view.screen.hint")}
          </p>
          <Button block loading={back.isPending} onClick={() => back.mutate()}>
            {t("browser.inCard.handBack")}
          </Button>
        </Locked>
      )}
    </div>
  );
}
