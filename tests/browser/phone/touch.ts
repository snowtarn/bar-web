// Emulated touch through the DevTools protocol: a phone-sized
// viewport that reports a coarse pointer, and fingers that tap, drag and pinch
// with real touch events (Input.dispatchTouchEvent), as a phone sends them.
import { setTimeout as pause } from "node:timers/promises";
import type { CDPSession, Page } from "playwright-core";

export interface Screen {
  width: number;
  height: number;
  touch: boolean;
  scale?: number; // device pixels per CSS pixel
}

export type Point = [number, number];

// A phone held sideways and a laptop, the screens the checks use most.
export const PHONE: Screen = { width: 844, height: 390, touch: true };
export const LAPTOP: Screen = { width: 1440, height: 900, touch: false };

// The layout checks' sizes.
export const SIZES: Screen[] = [
  { width: 667, height: 375, touch: true }, // a small phone
  PHONE,
  { width: 932, height: 430, touch: true }, // a large phone
  { width: 390, height: 844, touch: true }, // a phone held upright
  { width: 1180, height: 820, touch: true }, // a tablet
  { width: 1366, height: 768, touch: false }, // a small laptop
  LAPTOP,
  { width: 2560, height: 1440, touch: false }, // a large screen
];

// Playwright keeps its own viewport (and re-applies it, e.g. for screenshots):
// set it first, then the phone's pixel ratio, mobile flag and touch over it.
// A tap on a phone enters full screen (player/ui/screen.mjs), and a full-screen window
// cannot be resized: it is left first.
export async function emulate(page: Page, cdp: CDPSession, screen: Screen): Promise<void> {
  await page
    .evaluate(() => document.fullscreenElement && document.exitFullscreen())
    .catch(() => {});
  await page.setViewportSize({ width: screen.width, height: screen.height });
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: screen.width,
    height: screen.height,
    deviceScaleFactor: screen.scale ?? (screen.touch ? 3 : 1),
    mobile: screen.touch,
    screenOrientation: {
      type: screen.width >= screen.height ? "landscapePrimary" : "portraitPrimary",
      angle: screen.width >= screen.height ? 90 : 0,
    },
  });
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: screen.touch,
    maxTouchPoints: screen.touch ? 5 : 1,
  });
}

export async function stopEmulating(cdp: CDPSession): Promise<void> {
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp.send("Emulation.clearDeviceMetricsOverride");
}

function touches(points: Point[]) {
  return points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 }));
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

const SEND_MS = 5000;

// One touch event; an event the browser does not acknowledge in SEND_MS fails.
// `at`: the event's time (seconds since the epoch): a slow page (software
// rendering) handles events late, and the gestures go by the events' own times.
async function send(cdp: CDPSession, type: TouchType, points: Point[], at: number): Promise<void> {
  const sent = cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : touches(points),
    timestamp: at,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${type} not acknowledged in ${SEND_MS} ms`)),
      SEND_MS,
    );
  });
  try {
    await Promise.race([sent, late]);
  } finally {
    clearTimeout(timer);
  }
}

// The fingers' own clock: within a gesture it advances by the intended pauses
// only; a gesture starts no earlier than now (so the times stay current, and a
// double tap's two taps still come the intended time apart: see doubleTap).
class Clock {
  private t = Date.now() / 1000;

  after(ms: number): number {
    this.t += ms / 1000;
    return this.t;
  }

  startAfter(ms: number): number {
    this.t = Math.max(this.t + ms / 1000, Date.now() / 1000);
    return this.t;
  }
}

export class Fingers {
  private readonly cdp: CDPSession;
  readonly stepMs: number;
  private readonly clock = new Clock();

  constructor(cdp: CDPSession, stepMs = 16) {
    this.cdp = cdp;
    this.stepMs = stepMs;
  }

  // Sends an event `ms` after the last one (by the fingers' clock; also waited, roughly).
  private async send(type: TouchType, points: Point[], ms: number): Promise<void> {
    await pause(ms);
    const fresh = type === "touchStart" && !this.follows;
    this.follows = false;
    await send(this.cdp, type, points, fresh ? this.clock.startAfter(ms) : this.clock.after(ms));
  }

  // The next touch follows the last one closely (a double tap's second tap).
  private follows = false;

  async tap(at: Point): Promise<void> {
    await this.send("touchStart", [at], 0);
    await this.send("touchEnd", [], 40);
  }

  async doubleTap(at: Point): Promise<void> {
    await this.tap(at);
    this.clock.after(80);
    this.follows = true;
    await this.tap(at);
  }

  // Fingers move together from `from` to `to` (one array of points each) in `steps`.
  async move(from: Point[], to: Point[], steps: number, { lift = true } = {}): Promise<void> {
    await this.send("touchStart", from, 0);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const now = from.map(([x, y], f): Point => {
        const [tx, ty] = to[f] as Point;
        return [x + (tx - x) * k, y + (ty - y) * k];
      });
      await this.send("touchMove", now, this.stepMs);
    }
    if (lift) {
      await this.send("touchEnd", [], this.stepMs);
    }
  }

  drag(from: Point, to: Point, steps = 20): Promise<void> {
    return this.move([from], [to], steps);
  }

  // Draws from `from` to `to` and keeps the finger down until lift().
  hold(from: Point, to: Point, steps = 20): Promise<void> {
    return this.move([from], [to], steps, { lift: false });
  }

  lift(): Promise<void> {
    return this.send("touchEnd", [], this.stepMs);
  }

  // Two fingers about `centre`, `fromGap` apart, ending `toGap` apart.
  pinch(centre: Point, fromGap: number, toGap: number, steps = 20): Promise<void> {
    const [cx, cy] = centre;
    return this.move(
      [
        [cx - fromGap / 2, cy],
        [cx + fromGap / 2, cy],
      ],
      [
        [cx - toGap / 2, cy],
        [cx + toGap / 2, cy],
      ],
      steps,
    );
  }

  // A tap, then the second press drawn from `from` to `to`.
  async doubleTapDrag(from: Point, to: Point, steps = 15): Promise<void> {
    await this.tap(from);
    this.clock.after(80);
    this.follows = true;
    await this.move([from], [to], steps);
  }
}

export async function cdpOf(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}
