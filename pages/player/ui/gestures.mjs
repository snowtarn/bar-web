// Touch gestures from pointer events, no DOM: the page feeds down, move and up (CSS pixels, ms)
// and acts on the returned events. A double tap and move boxes, or right-drags with
// `secondDrag: "right"`; a held finger boxes too (the page calls hold(t)).
//   {type: "tap" | "doubletap", at}
//   {type: "pan", from, to}               {type: "panend", at, velocity}  (px/s)
//   {type: "pinch", from, to, scale, rotation}                     (radians, counter-clockwise)
//   {type: "box" | "boxend", from, to}    {type: "boxcancel"}
//   {type: "rdrag" | "rdragend", from, to}    {type: "rdragcancel"}   (secondDrag "right")
//   {type: "secondtap", at}   a second touch began close to a tap (a double tap may follow)
//   {type: "hold", at}        a held finger began a box (box events follow)

const GESTURE = {
  slopPx: 8, // a finger moved less than this has not moved
  tapMs: 300, // a press longer than this is not a tap
  doubleTapMs: 300, // the second tap starts within this of the first ending
  doubleTapPx: 40, // and this close to it
  velocityMs: 100, // a release's velocity is measured over this last stretch
  holdMs: 450, // a finger held this long without moving holds (the page's timer)
  secondDrag: "box", // what a double tap and move draws: "box" or "right" (a right drag)
};

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function wrapAngle(a) {
  if (a > Math.PI) return a - 2 * Math.PI;
  if (a < -Math.PI) return a + 2 * Math.PI;
  return a;
}

function spanOf(a, b) {
  return {
    centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    length: Math.max(1, distance(a, b)),
    angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
  };
}

// Pixels per second.
export function releaseVelocity(samples, t, ms) {
  const recent = samples.filter((s) => t - s.t <= ms);
  if (recent.length < 2) return [0, 0];
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dt = (last.t - first.t) / 1000;
  if (dt <= 0) return [0, 0];
  return [(last.at[0] - first.at[0]) / dt, (last.at[1] - first.at[1]) / dt];
}

export class Gestures {
  constructor(options = {}) {
    this.options = { ...GESTURE, ...options };
    this.fingers = new Map(); // id -> {at, start, t0}
    this.mode = "idle"; // press, second, pan, box, pinch
    this.lastTap = null; // {at, t}
    this.samples = [];
    this.span = null;
  }

  down(id, x, y, t) {
    const at = [x, y];
    if (this.fingers.size >= 2) return [];
    this.fingers.set(id, { at, start: at, t0: t });
    if (this.fingers.size === 2) return this.startPinch();
    this.mode = this.isSecondTap(at, t) ? "second" : "press";
    this.samples = [{ at, t }];
    return this.mode === "second" ? [{ type: "secondtap", at }] : [];
  }

  hold() {
    if (this.mode !== "press" || this.fingers.size !== 1) return [];
    const [finger] = this.fingers.values();
    this.mode = "box";
    this.lastTap = null;
    return [{ type: "hold", at: finger.at }];
  }

  move(id, x, y, t) {
    const finger = this.fingers.get(id);
    if (!finger) return [];
    const from = finger.at;
    finger.at = [x, y];
    if (this.mode === "pinch") return this.pinchMoved();
    this.samples.push({ at: finger.at, t });
    const moved = distance(finger.start, finger.at) >= this.options.slopPx;
    if (this.mode === "press" && moved) return this.begin("pan", finger.start, finger.at);
    if (this.mode === "second" && moved)
      return this.begin(this.secondMode(), finger.start, finger.at);
    if (this.mode === "pan") return [{ type: "pan", from, to: finger.at }];
    if (this.mode === "box" || this.mode === "rdrag")
      return [{ type: this.mode, from: finger.start, to: finger.at }];
    return [];
  }

  secondMode() {
    return this.options.secondDrag === "right" ? "rdrag" : "box";
  }

  up(id, x, y, t) {
    const finger = this.fingers.get(id);
    if (!finger) return [];
    finger.at = [x, y];
    this.samples.push({ at: finger.at, t });
    const events = this.ended(finger, t);
    this.fingers.delete(id);
    if (this.mode === "pinch") this.afterPinch(t);
    else this.mode = "idle";
    return events;
  }

  cancel(id) {
    if (!this.fingers.delete(id)) return [];
    const was = this.mode;
    if (this.fingers.size === 0) this.mode = "idle";
    else this.afterPinch(0);
    return was === "box" || was === "rdrag" ? [{ type: `${was}cancel` }] : [];
  }

  isSecondTap(at, t) {
    const last = this.lastTap;
    return (
      last !== null &&
      t - last.t <= this.options.doubleTapMs &&
      distance(last.at, at) <= this.options.doubleTapPx
    );
  }

  begin(mode, from, to) {
    this.mode = mode;
    this.lastTap = null;
    return [{ type: mode, from, to }];
  }

  startPinch() {
    const events =
      this.mode === "box" || this.mode === "rdrag" ? [{ type: `${this.mode}cancel` }] : [];
    this.mode = "pinch";
    this.lastTap = null;
    const [a, b] = [...this.fingers.values()];
    this.span = spanOf(a.at, b.at);
    return events;
  }

  pinchMoved() {
    const [a, b] = [...this.fingers.values()];
    const now = spanOf(a.at, b.at);
    const was = this.span;
    this.span = now;
    return [
      {
        type: "pinch",
        from: was.centre,
        to: now.centre,
        scale: now.length / was.length,
        rotation: wrapAngle(was.angle - now.angle), // screen y points down
      },
    ];
  }

  ended(finger, t) {
    const quick = t - finger.t0 <= this.options.tapMs;
    if (this.mode === "press" && quick) {
      this.lastTap = { at: finger.at, t };
      return [{ type: "tap", at: finger.at }];
    }
    if (this.mode === "second") {
      this.lastTap = null;
      return quick ? [{ type: "doubletap", at: finger.at }] : [];
    }
    if (this.mode === "pan") {
      const velocity = releaseVelocity(this.samples, t, this.options.velocityMs);
      return [{ type: "panend", at: finger.at, velocity }];
    }
    if (this.mode === "box" || this.mode === "rdrag")
      return [{ type: `${this.mode}end`, from: finger.start, to: finger.at }];
    return [];
  }

  // One finger of a pinch lifted: the other pans on from where it is.
  afterPinch(t) {
    if (this.fingers.size === 0) {
      this.mode = "idle";
      return;
    }
    this.mode = this.fingers.size === 1 ? "pan" : "pinch";
    const [rest] = [...this.fingers.values()];
    this.samples = [{ at: rest.at, t }];
  }
}
