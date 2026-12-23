import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CAMERA_KEYS,
  CameraInput,
  type CameraKeys,
  type CameraSettings,
  DEFAULT_CAMERA_SETTINGS,
  edgeMove,
  PLAY_CAMERA_KEYS,
} from "./camera-input.ts";
import { OrbitCamera } from "./orbit-camera.ts";

type Pose = { x: number; z: number; yaw: number; pitch: number; distance: number };

function pose(c: OrbitCamera): Pose {
  return { x: c.target[0], z: c.target[2], yaw: c.yaw, pitch: c.pitch, distance: c.distance };
}

// The camera's pose before and after `key` is held for a tenth of a second.
function hold(key: string, map: CameraKeys = CAMERA_KEYS): { before: Pose; after: Pose } {
  const camera = new OrbitCamera();
  camera.target.set([2000, 0, 2000]);
  camera.distance = 1500;
  camera.pitch = 0.8;
  const input = new CameraInput(camera);
  input.keys = map;
  const keys = new EventTarget();
  input.attach(new EventTarget() as HTMLCanvasElement, keys as Window);
  const before = pose(camera);
  keys.dispatchEvent(Object.assign(new Event("keydown"), { key }));
  input.update(0.1);
  input.detach();
  return { before, after: pose(camera) };
}

function moved(key: string, map: CameraKeys = CAMERA_KEYS): (keyof Pose)[] {
  const { before, after } = hold(key, map);
  return (Object.keys(before) as (keyof Pose)[]).filter((k) => before[k] !== after[k]);
}

test("every listed key moves the camera, in either case", () => {
  for (const keys of Object.values(CAMERA_KEYS))
    for (const key of keys) {
      assert.notDeepEqual(moved(key), [], key);
      assert.deepEqual(moved(key.toUpperCase()), moved(key), key);
    }
});

test("the keys turn, tilt and zoom as their names say", () => {
  assert.deepEqual(moved("q"), ["yaw"]);
  assert.deepEqual(moved("r"), ["pitch"]);
  assert.ok(hold("+").after.distance < hold("+").before.distance);
  assert.ok(hold("-").after.distance > hold("-").before.distance);
});

test("a key that is not listed leaves the camera alone", () => {
  assert.deepEqual(moved("m"), []);
});

test("with the play keys the arrows pan and the letters are left to the engine", () => {
  assert.deepEqual(moved("arrowleft", PLAY_CAMERA_KEYS), ["x"]);
  assert.deepEqual(moved("pageup", PLAY_CAMERA_KEYS), ["distance"]);
  for (const key of ["a", "w", "q", "r", "+"])
    assert.deepEqual(moved(key, PLAY_CAMERA_KEYS), [], key);
});

type LetGo = (input: CameraInput, canvas: EventTarget, window: EventTarget) => void;

// The camera's pose after a drag of 50 pixels with `button` (and `keys`), let go of after the
// press by `letGo` (or not); `set` sets the input up first.
function drag(button: number, { letGo = () => {}, keys = {}, set = () => {} }: DragOptions = {}) {
  const camera = new OrbitCamera();
  const input = new CameraInput(camera);
  set(input);
  const canvas = Object.assign(new EventTarget(), { setPointerCapture: () => {} });
  const window = new EventTarget();
  input.attach(canvas as unknown as HTMLCanvasElement, window as Window);
  const before = pose(camera);
  const pointer = (type: string, clientX: number) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { button, clientX, clientY: 0, ...keys }));
  pointer("pointerdown", 0);
  letGo(input, canvas, window);
  pointer("pointermove", 50);
  input.detach();
  return { before, after: pose(camera) };
}

interface DragOptions {
  letGo?: LetGo;
  keys?: { altKey?: boolean; shiftKey?: boolean };
  set?: (input: CameraInput) => void;
}

const rightDrag = (letGo: LetGo) => drag(2, { letGo });

test("a right drag turns the camera unless the drag was let go of", () => {
  const turned = rightDrag(() => {});
  assert.notEqual(turned.after.yaw, turned.before.yaw);
  const ends: Record<string, Parameters<typeof rightDrag>[0]> = {
    "a page feature took it": (input) => input.releaseDrag(),
    "the capture was lost": (_, canvas) => canvas.dispatchEvent(new Event("lostpointercapture")),
    "the press was cancelled": (_, canvas) => canvas.dispatchEvent(new Event("pointercancel")),
    "the window lost the focus": (_, __, window) => window.dispatchEvent(new Event("blur")),
  };
  for (const [why, end] of Object.entries(ends)) {
    const kept = rightDrag(end);
    assert.deepEqual(kept.after, kept.before, why);
  }
});

test("where the right button gives orders a right drag leaves the camera alone", () => {
  const kept = drag(2, { set: (input) => (input.rightRotates = false) });
  assert.deepEqual(kept.after, kept.before);
});

test("a middle drag pans, with alt it rotates (the engine's moverotate)", () => {
  const panned = drag(1);
  assert.equal(panned.after.yaw, panned.before.yaw);
  assert.notDeepEqual(panned.after, panned.before);
  const turned = drag(1, { keys: { altKey: true } });
  assert.notEqual(turned.after.yaw, turned.before.yaw);
});

test("the edge move is the engine's: full at the edge, fading across 2 % of the view", () => {
  assert.deepEqual(edgeMove(500, 300, 1000, 600), [0, 0]);
  assert.deepEqual(edgeMove(0, 300, 1000, 600), [-1, 0]); // left
  assert.deepEqual(edgeMove(999, 300, 1000, 600), [1, 0]); // right
  assert.deepEqual(edgeMove(500, 0, 1000, 600), [0, 1]); // top: forward
  assert.deepEqual(edgeMove(500, 599, 1000, 600), [0, -1]); // bottom: back
  assert.deepEqual(edgeMove(10, 300, 1000, 600), [-0.5, 0]); // halfway into the 20 pixels
  assert.deepEqual(edgeMove(20, 300, 1000, 600), [0, 0]);
  assert.deepEqual(edgeMove(-40, -40, 1000, 600), [-1, 1]); // beyond the edge: as at it
});

// Where the camera's target is after the pointer at client (x, y) over a 1000 by 600 canvas
// for the frames `dts` (seconds), with the edge move on or off.
function edgeAfter(x: number, y: number, dts: number[], on = true, leave = false): number[] {
  return edgeWith(x, y, dts, leave, { edgeScroll: on });
}

function edgeWith(
  x: number,
  y: number,
  dts: number[],
  leave: boolean,
  set: Partial<CameraInput>,
  onElement = false,
): number[] {
  const camera = new OrbitCamera();
  camera.distance = 1000;
  const input = Object.assign(new CameraInput(camera), set);
  const rect = { left: 0, top: 0, width: 1000, height: 600 };
  const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => rect });
  const window = new EventTarget();
  input.attach(canvas as unknown as HTMLCanvasElement, window as Window);
  const move = Object.assign(new Event("pointermove"), { clientX: x, clientY: y });
  Object.defineProperty(move, "target", { value: onElement ? new EventTarget() : canvas });
  window.dispatchEvent(move);
  if (leave) window.dispatchEvent(Object.assign(new Event("pointerout"), { relatedTarget: null }));
  for (const dt of dts) input.update(dt);
  input.detach();
  return [camera.target[0], camera.target[2]].map((v) => Math.round(v * 1000) / 1000);
}

test("the pointer at an edge pans the camera by time, not by frames", () => {
  const still = [0, 0];
  assert.notDeepEqual(edgeAfter(0, 300, [0.1]), still);
  assert.deepEqual(edgeAfter(0, 300, [0.05, 0.05]), edgeAfter(0, 300, [0.1]));
  assert.deepEqual(edgeAfter(500, 300, [0.1]), still);
  assert.deepEqual(edgeAfter(0, 300, [0.1], false), still); // edge scrolling off
  assert.deepEqual(edgeAfter(0, 300, [0.1], true, true), still); // the pointer left the window
});

test("panning keeps the point looked at over the map", () => {
  const camera = new OrbitCamera();
  camera.target.set([100, 0, 3900]);
  camera.distance = 1000;
  const input = new CameraInput(camera);
  input.bounds = { width: 4000, height: 4000 };
  const keys = new EventTarget();
  input.attach(new EventTarget() as HTMLCanvasElement, keys as Window);
  keys.dispatchEvent(Object.assign(new Event("keydown"), { key: "a" })); // left, for seconds
  input.update(5);
  input.detach();
  assert.equal(camera.target[0], 0);
});

test("a wheel turn a page hands over zooms as the wheel does: in when turned up", () => {
  const camera = new OrbitCamera();
  camera.distance = 1500;
  const input = new CameraInput(camera);
  const far = camera.distance;
  input.wheelZoom(-100);
  assert.ok(camera.distance < far);
  input.wheelZoom(100);
  assert.ok(Math.abs(camera.distance - far) < 1e-9 * far, "back where it was");
});

test("a wheel zoom is undone exactly, at the camera's nearest too", () => {
  const camera = new OrbitCamera();
  camera.distance = 1500;
  const input = new CameraInput(camera);
  input.unzoom(input.wheelZoom(-300));
  assert.ok(Math.abs(camera.distance - 1500) < 1e-9 * 1500);
  for (let i = 0; i < 200; i++) input.wheelZoom(-300); // as near as it goes
  const nearest = camera.distance;
  input.unzoom(input.wheelZoom(-300));
  assert.equal(camera.distance, nearest);
});

// A camera input with the settings `set` over the defaults, 1500 away from the target.
function inputWith(set: Partial<CameraSettings>): { camera: OrbitCamera; input: CameraInput } {
  const camera = new OrbitCamera();
  camera.distance = 1500;
  const input = new CameraInput(camera);
  input.settings = { ...DEFAULT_CAMERA_SETTINGS, ...set };
  return { camera, input };
}

test("the move speed scales the keys' pan", () => {
  const panned = (moveSpeed: number): number => {
    const { camera, input } = inputWith({ moveSpeed });
    const keys = new EventTarget();
    input.attach(new EventTarget() as HTMLCanvasElement, keys as Window);
    keys.dispatchEvent(Object.assign(new Event("keydown"), { key: "d" }));
    input.update(0.1);
    input.detach();
    return Math.abs(camera.target[0]);
  };
  assert.ok(Math.abs(panned(2) - 2 * panned(1)) < 1e-9);
});

test("the zoom speed scales the wheel, reverse scrolling turns it", () => {
  const distanceAfter = (set: Partial<CameraSettings>): number => {
    const { camera, input } = inputWith(set);
    input.wheelZoom(-100);
    return camera.distance;
  };
  const normal = distanceAfter({});
  assert.ok(distanceAfter({ zoomSpeed: 2 }) < normal, "faster: nearer");
  assert.ok(distanceAfter({ zoomSpeed: 0.5 }) > normal, "slower: not so near");
  assert.ok(distanceAfter({ reverseZoom: true }) > 1500, "reversed: a turn up zooms out");
});

test("over a panel only the outermost two pixels of the view pan the camera", () => {
  const overPanel = ([x]: [number, number]) => x > 900;
  const at = (x: number, y: number) =>
    edgeWith(x, y, [0.1], false, { edgeScroll: true, overPanel });
  assert.deepEqual(at(990, 5), [0, 0]); // a button in the corner
  assert.deepEqual(at(998, 5), edgeAfter(998, 300, [0.1])); // sideways alone
  assert.deepEqual(at(950, 1), edgeAfter(950, 1, [0.1]));
  assert.deepEqual(at(500, 5), edgeAfter(500, 5, [0.1])); // beside the panel
});

test("over an element of the page only the outermost two pixels pan the camera", () => {
  const at = (x: number, y: number) => edgeWith(x, y, [0.1], false, { edgeScroll: true }, true);
  assert.deepEqual(at(990, 5), [0, 0]);
  assert.deepEqual(at(998, 300), edgeAfter(998, 300, [0.1]));
});

test("a narrower edge band leaves the pointer near the edge still", () => {
  assert.deepEqual(edgeMove(15, 300, 1000, 600, 0.01), [0, 0]);
  assert.deepEqual(edgeMove(15, 300, 1000, 600, 0.05), [-0.7, 0]);
});

test("the edge settings turn the edge move off", () => {
  const camera = new OrbitCamera();
  const input = new CameraInput(camera);
  input.edgeScroll = true;
  input.settings = { ...DEFAULT_CAMERA_SETTINGS, edgeScroll: false };
  const rect = { left: 0, top: 0, width: 1000, height: 600 };
  const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => rect });
  const window = new EventTarget();
  input.attach(canvas as unknown as HTMLCanvasElement, window as Window);
  window.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: 0, clientY: 300 }));
  input.update(0.1);
  input.detach();
  assert.deepEqual([camera.target[0], camera.target[2]], [0, 0]);
});

// A camera input with the pointer at (x, y) over a 1000 x 600 canvas, tilted so the ground shows.
function inputWithPointer(set: Partial<CameraSettings>, x: number, y: number) {
  const { camera, input } = inputWith(set);
  const rect = { left: 0, top: 0, width: 1000, height: 600 };
  const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => rect });
  const window = new EventTarget();
  input.attach(canvas as unknown as HTMLCanvasElement, window as Window);
  window.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: x, clientY: y }));
  return { camera, input };
}

test("zooming in keeps the ground under the pointer, zooming out only with its setting", () => {
  const { camera, input } = inputWithPointer({}, 900, 500);
  input.wheelZoom(-300);
  assert.ok((camera.target[0] as number) > 1, "the view moved towards the pointer");
  const out = inputWithPointer({}, 900, 500);
  out.input.wheelZoom(300);
  assert.equal(out.camera.target[0], 0, "zoom out from the middle by default");
  const outFrom = inputWithPointer({ zoomOutFromPointer: true }, 900, 500);
  outFrom.input.wheelZoom(300);
  assert.ok((outFrom.camera.target[0] as number) < -1, "zoom out away from the pointer");
});

test("without zoom to cursor the wheel zooms on the middle, and unzoom restores the view", () => {
  const { camera, input } = inputWithPointer({ zoomInToPointer: false }, 900, 500);
  input.wheelZoom(-300);
  assert.equal(camera.target[0], 0);
  const on = inputWithPointer({}, 900, 500);
  on.input.unzoom(on.input.wheelZoom(-300));
  assert.deepEqual([on.camera.target[0], on.camera.distance], [0, 1500]);
});

test("the nearest distance setting stops the zoom there", () => {
  const { camera, input } = inputWith({ minDistance: 800 });
  for (let i = 0; i < 50; i++) input.wheelZoom(-300);
  assert.equal(camera.distance, 800);
  input.settings = { ...DEFAULT_CAMERA_SETTINGS, minDistance: 0 };
  input.wheelZoom(-3000);
  assert.ok(camera.distance < 800);
});
