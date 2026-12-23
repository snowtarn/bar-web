// Mouse and keyboard control of the orbit camera:
//   left drag: pan            right drag (or shift + left drag): rotate
//   middle drag: pan (also when the left button selects: leftPans false)
//   alt + middle drag: rotate (the engine's moverotate on alt)
//   with rightRotates off (the right button gives orders) the right button is left alone
//   wheel: zoom               W A S D / arrows: pan     Q E: rotate     R F: tilt
//   + -: zoom
//   the pointer at the canvas's edges: pan (edgeScroll, as the engine's edge move)
// Events only change state; update(dt) applies held keys and the edge once per drawn frame.
import { CameraTouch, type Viewport } from "./camera-touch.ts";
import { MIN_DISTANCE, type OrbitCamera } from "./orbit-camera.ts";

/** The keys that move the camera (KeyboardEvent.key, lower case), by what they do: what the
 * camera reads, and what the page's list of shortcuts shows. */
export const CAMERA_KEYS = {
  panLeft: ["a", "arrowleft"],
  panRight: ["d", "arrowright"],
  panForward: ["w", "arrowup"],
  panBack: ["s", "arrowdown"],
  turnLeft: ["q"],
  turnRight: ["e"],
  tiltUp: ["r"],
  tiltDown: ["f"],
  zoomIn: ["+", "="],
  zoomOut: ["-", "_"],
} as const satisfies Record<string, readonly string[]>;

type CameraMove = keyof typeof CAMERA_KEYS;

/** Which keys do each camera move. */
export type CameraKeys = Readonly<Record<CameraMove, readonly string[]>>;

/** The camera's keys in a game the player plays, as BAR's Grid keymap has them (`moveforward`,
 * `moveleft`, … on the arrows, `moveup` and `movedown` on page up and down): the letters are the
 * engine's (its key bindings). */
export const PLAY_CAMERA_KEYS: CameraKeys = {
  panLeft: ["arrowleft"],
  panRight: ["arrowright"],
  panForward: ["arrowup"],
  panBack: ["arrowdown"],
  turnLeft: [],
  turnRight: [],
  tiltUp: [],
  tiltDown: [],
  zoomIn: ["pagedown"],
  zoomOut: ["pageup"],
};

/** How the player has set the camera (BAR's Control settings): factors of the defaults. */
export interface CameraSettings {
  /** The keys' and the screen edge's pan speed (BAR's "move speed", 1 at its default). */
  moveSpeed: number;
  /** The wheel's zoom speed (BAR's "scroll zoom speed", 1 at its default). */
  zoomSpeed: number;
  /** The wheel zooms the other way (BAR's "reverse scrolling"). */
  reverseZoom: boolean;
  /** Dragging up tilts the other way (BAR's "invert mouse"). */
  invertMouse: boolean;
  /** Whether the pointer at the edges pans, in a game that lets it (BAR's "screen edge moves camera"). */
  edgeScroll: boolean;
  /** The edge band's width, a fraction of the view (BAR's "edge width"). */
  edgeWidth: number;
  /** The wheel zooming in keeps the ground under the pointer in place (BAR's "zoom to cursor"). */
  zoomInToPointer: boolean;
  /** The same for zooming out (BAR's "zoom from cursor"). */
  zoomOutFromPointer: boolean;
  /** The nearest the camera comes to what it looks at, in elmos (BAR's "limit camera zoom"; 0: the renderer's own nearest). */
  minDistance: number;
}

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  moveSpeed: 1,
  zoomSpeed: 1,
  reverseZoom: false,
  invertMouse: false,
  edgeScroll: true,
  edgeWidth: 0.02,
  zoomInToPointer: true,
  zoomOutFromPointer: false,
  minDistance: 0,
};

const KEY_PAN_PER_SECOND = 0.8; // of the camera distance
const KEY_TURN_PER_SECOND = 1.5; // radians
const KEY_ZOOM_PER_SECOND = 2.5; // factor
const DRAG_TURN_PER_PIXEL = 0.005;
// The engine's edge move (Camera.cpp, EdgeMoveWidth and EdgeMoveDynamic): a band (BAR: 2 % by default) of the
// view's width (and height) along its edges, at least a pixel; the speed is the keys' at the
// very edge and fades to nothing across the band.

/** How the pointer at (x, y) CSS pixels of a view `width` by `height` scrolls: [right, forward],
 * each -1..1, as the engine's edge move does (0 away from the edges). */
export function edgeMove(
  x: number,
  y: number,
  width: number,
  height: number,
  band = DEFAULT_CAMERA_SETTINGS.edgeWidth,
): [number, number] {
  return [0 - edgeAxis(x, width, band), edgeAxis(y, height, band)]; // 0 - : no negative zero
}

// -1..1 toward the near edge of [0, size): positive near 0, negative near the far end.
function edgeAxis(at: number, size: number, fraction: number): number {
  const band = Math.max(1, size * fraction);
  const clamped = Math.min(size - 1, Math.max(0, at));
  const toFar = size - 1 - clamped;
  if (clamped < band) return (band - clamped) / band;
  if (toFar < band) return -(band - toFar) / band;
  return 0;
}
const PANEL_EDGE = 2; // pixels at the view's edges that pan under a panel too

/** The edge move over a panel of the page's: only from the view's outermost pixels, so that a
 * panel at an edge can be used without the view moving away. */
export function panelEdgeMove(
  move: readonly [number, number],
  x: number,
  y: number,
  width: number,
  height: number,
): [number, number] {
  return [outermost(x, width) ? move[0] : 0, outermost(y, height) ? move[1] : 0];
}

const outermost = (at: number, size: number): boolean => at < PANEL_EDGE || at >= size - PANEL_EDGE;

const WHEEL_ZOOM_PER_PIXEL = 0.001;

export class CameraInput {
  private readonly held = new Set<string>();
  private readonly camera: OrbitCamera;
  private dragging: "pan" | "rotate" | null = null;
  private lastX = 0;
  private lastY = 0;
  changed = true; // since the camera was last published
  /** Off: the left button is the page's (selection); pan with the middle button. */
  leftPans = true;
  /** Off: the right button is the page's (orders); rotate with alt and the middle button. */
  rightRotates = true;
  /** The keys it reads (CAMERA_KEYS by default). */
  keys: CameraKeys = CAMERA_KEYS;
  /** Whether the pointer at the canvas's edges pans (edgeMove). */
  edgeScroll = false;
  /** Whether a panel drawn in the canvas lies at a point of it (CSS pixels): panelEdgeMove. The
   * page's elements over the canvas count as panels too. */
  overPanel: (at: [number, number]) => boolean = () => false;
  /** How the player set the camera (replace the object to change it). */
  get settings(): CameraSettings {
    return this.current;
  }

  set settings(settings: CameraSettings) {
    this.current = settings;
    // the camera's nearest, as the player set it (at least the renderer's own)
    this.camera.minDistance = Math.max(MIN_DISTANCE, settings.minDistance);
  }

  private current: CameraSettings = DEFAULT_CAMERA_SETTINGS;
  /** The map (elmos) the point looked at stays over when the camera pans; null: anywhere. */
  bounds: { width: number; height: number } | null = null;
  private beforeZoom: { target: Float32Array; distance: number } | null = null;
  private pointer: [number, number] | null = null; // client pixels; null: out of the window
  private onElement = false; // the pointer is over an element of the page's that covers the canvas
  private canvas: HTMLCanvasElement | null = null;
  private readonly listening = new AbortController();

  constructor(camera: OrbitCamera) {
    this.camera = camera;
  }

  attach(canvas: HTMLCanvasElement, keys: Window): void {
    const { signal } = this.listening;
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    canvas.addEventListener("pointerdown", (e) => this.pointerDown(canvas, e), { signal });
    canvas.addEventListener("pointermove", (e) => this.pointerMove(canvas, e), { signal });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
      canvas.addEventListener(type, () => this.releaseDrag(), { signal });
    canvas.addEventListener("wheel", (e) => this.wheel(e), { passive: false, signal });
    keys.addEventListener("keydown", (e) => this.held.add(e.key.toLowerCase()), { signal });
    keys.addEventListener("keyup", (e) => this.held.delete(e.key.toLowerCase()), { signal });
    keys.addEventListener("blur", () => this.letGo(), { signal });
    this.canvas = canvas;
    // the pointer anywhere in the window (over the page's panels too), for the edges
    keys.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType === "touch") return;
        this.pointer = [e.clientX, e.clientY];
        this.onElement = e.target !== canvas;
      },
      { signal },
    );
    keys.addEventListener("pointerout", (e) => this.pointerOut(e), { signal });
  }

  // Lets go of everything held: the window lost the focus.
  private letGo(): void {
    this.held.clear();
    this.releaseDrag();
    this.pointer = null;
  }

  // The pointer left the window (an event out of an element with nowhere new to go).
  private pointerOut(e: PointerEvent): void {
    if (e.relatedTarget === null) this.pointer = null;
  }

  /** Lets go of the drag in progress: a page feature took the press (a formation line). */
  releaseDrag(): void {
    this.dragging = null;
  }

  /** Removes every listener attach added. */
  detach(): void {
    this.listening.abort();
  }

  // Applies the held keys for dt seconds.
  update(dt: number): void {
    this.edgePan(dt);
    if (this.held.size === 0) return;
    const pan = this.panPerSecond() * dt;
    const turn = KEY_TURN_PER_SECOND * dt;
    this.pan(
      pan * (this.axis("panRight") - this.axis("panLeft")),
      pan * (this.axis("panForward") - this.axis("panBack")),
    );
    this.camera.rotate(
      turn * (this.axis("turnRight") - this.axis("turnLeft")),
      turn * (this.axis("tiltUp") - this.axis("tiltDown")),
    );
    const zoom = this.axis("zoomOut") - this.axis("zoomIn");
    if (zoom !== 0) this.camera.zoom(KEY_ZOOM_PER_SECOND ** (zoom * dt));
    this.changed = true;
  }

  // Pans for dt seconds by where the pointer is at the canvas's edges (edgeMove).
  private edgePan(dt: number): void {
    if (!this.edgeScroll || !this.settings.edgeScroll) return;
    if (this.pointer === null || this.canvas === null) return;
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = [this.pointer[0] - r.left, this.pointer[1] - r.top];
    let move = edgeMove(x, y, r.width, r.height, this.settings.edgeWidth);
    if (move[0] === 0 && move[1] === 0) return;
    if (this.onElement || this.overPanel([x, y]))
      move = panelEdgeMove(move, x, y, r.width, r.height);
    const [right, forward] = move;
    if (right === 0 && forward === 0) return;
    const pan = this.panPerSecond() * dt;
    this.pan(pan * right, pan * forward);
    this.changed = true;
  }

  private panPerSecond(): number {
    return KEY_PAN_PER_SECOND * this.camera.distance * this.settings.moveSpeed;
  }

  // Pans as the camera does, keeping the point looked at over the map.
  private pan(right: number, forward: number): void {
    this.camera.pan(right, forward);
    this.camera.keepOver(this.bounds);
  }

  private axis(move: CameraMove): number {
    return this.keys[move].some((key) => this.held.has(key)) ? 1 : 0;
  }

  private pointerDown(canvas: HTMLCanvasElement, e: PointerEvent): void {
    this.dragging = this.dragFor(e);
    if (this.dragging === null) return;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  }

  // What a press of e's button does to the camera; null: the button is the page's.
  private dragFor(e: PointerEvent): "pan" | "rotate" | null {
    if (e.button === 0) return !this.leftPans ? null : e.shiftKey ? "rotate" : "pan";
    if (e.button === 2) return this.rightRotates ? "rotate" : null;
    return e.altKey ? "rotate" : "pan";
  }

  private pointerMove(canvas: HTMLCanvasElement, e: PointerEvent): void {
    if (this.dragging === null) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (this.dragging === "rotate") {
      const tilt = this.settings.invertMouse ? -dy : dy;
      this.camera.rotate(-dx * DRAG_TURN_PER_PIXEL, tilt * DRAG_TURN_PER_PIXEL);
    } else {
      const perPixel = this.camera.perPixel(canvas.clientHeight);
      this.pan(-dx * perPixel, dy * perPixel);
    }
    this.changed = true;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    this.wheelZoom(e.deltaY);
  }

  /** Zooms as a wheel turn of deltaY (WheelEvent.deltaY) does, for a page that hands the
   * camera the wheel itself; returns the factor the distance changed by (the zoom stops at the
   * camera's nearest and farthest). */
  wheelZoom(deltaY: number): number {
    const camera = this.camera;
    this.beforeZoom = { target: Float32Array.from(camera.target), distance: camera.distance };
    const { zoomSpeed, reverseZoom, zoomInToPointer, zoomOutFromPointer } = this.settings;
    const factor = Math.exp(deltaY * zoomSpeed * (reverseZoom ? -1 : 1) * WHEEL_ZOOM_PER_PIXEL);
    const keepPointer = factor < 1 ? zoomInToPointer : zoomOutFromPointer;
    const over = keepPointer ? this.pointerOnCanvas() : null;
    if (over) this.touch().zoomAt(over.at, factor, over.viewport);
    else camera.zoom(factor);
    this.changed = true;
    return camera.distance / this.beforeZoom.distance;
  }

  // The pointer over the canvas: its pixel and the canvas's size, or null.
  private pointerOnCanvas(): { at: [number, number]; viewport: Viewport } | null {
    if (!this.pointer || !this.canvas) return null;
    const r = this.canvas.getBoundingClientRect();
    const at: [number, number] = [this.pointer[0] - r.left, this.pointer[1] - r.top];
    const inside = at[0] >= 0 && at[1] >= 0 && at[0] <= r.width && at[1] <= r.height;
    return inside ? { at, viewport: { width: r.width, height: r.height } } : null;
  }

  private touch(): CameraTouch {
    const touch = new CameraTouch(this.camera);
    touch.bounds = this.bounds;
    return touch;
  }

  /** Undoes a zoom by `factor` (what wheelZoom returned): the wheel turn was a panel's. */
  unzoom(factor: number): void {
    const before = this.beforeZoom;
    if (before && Math.abs(this.camera.distance / before.distance - factor) < 1e-6) {
      this.camera.target.set(before.target);
      this.camera.distance = before.distance;
    } else this.camera.zoom(1 / factor);
    this.changed = true;
  }
}
