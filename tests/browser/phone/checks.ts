// The phone interface's checks in a browser:
// emulated touch on a phone-sized landscape viewport (pan, pinch, inertia,
// double tap, tap and box selection, each panel opened and closed, the bar
// hiding and coming back, scrubbing), the layout check at several sizes, and
// the desktop page with mouse and keyboard. Each returns plain results; the
// cli writes them and the screenshots.
import { setTimeout as wait } from "node:timers/promises";
import type { CDPSession, Page } from "playwright-core";
import { whilePageMoves } from "../src/page-watch.ts";
import { CLOSERS, type Problem, sampleControls, verdict } from "./reach.ts";
import { panelsScroll } from "./scrolling.ts";
import { emulate, Fingers, PHONE, SIZES } from "./touch.ts";

// What the watch page exposes for these checks (watch.mjs: player, viewer, hud,
// the interface), and the frame counter the checks put in the page.
declare global {
  // biome-ignore lint/suspicious/noExplicitAny: the page's own modules are untyped (.mjs)
  var ui: any;
  var frameCount: { n: number; times: number[]; on: boolean };
}

type Point = [number, number];
type Result = Record<string, unknown>;

// What the page knows (globalThis.ui of watch.mjs), read in the page.
function camera(page: Page) {
  return page.evaluate(() => {
    const c = globalThis.ui.viewer.camera;
    return { x: c.target[0], z: c.target[2], distance: c.distance, yaw: c.yaw };
  });
}

function flag(page: Page, name: string): Promise<boolean> {
  return page.evaluate((n) => document.documentElement.hasAttribute(`data-${n}`), name);
}

function attr(page: Page, name: string): Promise<string | null> {
  return page.evaluate((n) => document.documentElement.getAttribute(`data-${n}`), name);
}

function selection(page: Page): Promise<number[]> {
  return page.evaluate(() => globalThis.ui.viewer.selection);
}

// The ground point under a CSS pixel, by the renderer's own function.
function groundAt(page: Page, at: Point): Promise<[number, number] | null> {
  return page.evaluate(async (p) => {
    const m = await import("/renderer/ts/scene/dist/index.js" as string);
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const view = { width: canvas.clientWidth, height: canvas.clientHeight };
    return m.groundPoint(globalThis.ui.viewer.camera, p, view);
  }, at);
}

async function centreOf(page: Page, selector: string): Promise<Point> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} is not shown`);
  return [box.x + box.width / 2, box.y + box.height / 2];
}

// Animation frames per second in the page while `during` runs.
async function frameRate(page: Page, during: () => Promise<void>) {
  await page.evaluate(() => {
    const g = globalThis;
    g.frameCount = { n: 0, times: [] as number[], on: true };
    const tick = (t: number) => {
      if (!g.frameCount.on) return;
      g.frameCount.n++;
      g.frameCount.times.push(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const started = Date.now();
  await during();
  const seconds = (Date.now() - started) / 1000;
  const { n, longest } = await page.evaluate(() => {
    const f = globalThis.frameCount;
    f.on = false;
    let longest = 0;
    for (let i = 1; i < f.times.length; i++)
      longest = Math.max(longest, f.times[i] - f.times[i - 1]);
    return { n: f.n, longest };
  });
  return { fps: Math.round((n / seconds) * 10) / 10, longestFrameMs: Math.round(longest), seconds };
}

// A unit drawn on screen in the middle part of the canvas (CSS pixels), or null.
function unitOnScreen(page: Page): Promise<{ id: number; at: Point } | null> {
  return page.evaluate(() => {
    const { viewer } = globalThis.ui;
    const dpr = viewer.pixelRatio;
    const [w, h] = [innerWidth, innerHeight];
    for (const id of viewer.units.ids()) {
      const [x, y, z] = viewer.units.position(id);
      const p = viewer.screenPoint(x, y + 8, z);
      const at: [number, number] = [p.x / dpr, p.y / dpr];
      if (
        at[0] > w * 0.3 &&
        at[0] < w * 0.7 &&
        at[1] > h * 0.25 &&
        at[1] < h * 0.6 &&
        viewer.pick(p.x, p.y) === id
      )
        return { id, at };
    }
    return null;
  });
}

// Looks at the middle of the map from close, so that the map's edge does not stop a pan.
function zoomIn(page: Page): Promise<void> {
  return page.evaluate(() => {
    const { viewer } = globalThis.ui;
    const { width, height } = viewer.mapSize();
    viewer.camera.target[0] = width / 2;
    viewer.camera.target[2] = height / 2;
    viewer.camera.distance = 2500;
    viewer.cameraMoved();
  });
}

async function panKeepsGround(page: Page, fingers: Fingers) {
  const from: Point = [480, 200];
  const to: Point = [330, 150];
  const grabbed = await groundAt(page, from);
  await fingers.move([from], [to], 20, { lift: false });
  const under = await groundAt(page, to);
  const before = await camera(page);
  await fingers.move([to], [[200, 150]], 4); // a quick flick, then lift
  const atLift = await camera(page);
  await wait(250);
  const later = await camera(page);
  const off = grabbed && under ? Math.hypot(grabbed[0] - under[0], grabbed[1] - under[1]) : null;
  return {
    groundUnderFingerOff: off === null ? null : Math.round(off * 10) / 10,
    moved: Math.round(Math.hypot(atLift.x - before.x, atLift.z - before.z)),
    inertiaAfterLift: Math.round(Math.hypot(later.x - atLift.x, later.z - atLift.z)),
  };
}

async function pinchZooms(page: Page, fingers: Fingers) {
  const before = await camera(page);
  await fingers.pinch([420, 200], 100, 250);
  await wait(100);
  const spread = await camera(page);
  await fingers.pinch([420, 200], 250, 100);
  await wait(100);
  const back = await camera(page);
  return {
    distanceRatioSpread: Math.round((spread.distance / before.distance) * 100) / 100,
    distanceRatioBack: Math.round((back.distance / spread.distance) * 100) / 100,
    yawChanged: Math.abs(back.yaw - before.yaw) > 1e-6,
  };
}

async function doubleTapZooms(page: Page, fingers: Fingers) {
  const before = await camera(page);
  await fingers.doubleTap([420, 200]);
  await wait(150);
  const after = await camera(page);
  return { distanceRatio: Math.round((after.distance / before.distance) * 100) / 100 };
}

// Through the interface's transport: the recording's player, or the
// engine, which simulates forward to the frame and then pauses there.
async function seekAndFit(page: Page, frame: number): Promise<void> {
  await page.evaluate(async (f) => {
    const { transport } = globalThis.ui.ui.ctx;
    transport.setPlayback(1, true);
    await transport.seek(f);
  }, frame);
  const reached = page.waitForFunction((f) => globalThis.ui.viewer.units.frame >= f, frame, {
    timeout: 0,
  });
  await whilePageMoves(page, reached, 300_000); // an engine simulates up to the frame first
  await page.evaluate(() => globalThis.ui.viewer.fitUnits());
  await wait(500);
}

async function tapsSelect(page: Page, fingers: Fingers) {
  const unit = await unitOnScreen(page);
  let tapped = null;
  if (unit) {
    await fingers.tap(unit.at);
    await wait(300);
    tapped = {
      unit: unit.id,
      selected: await selection(page),
      unitPanelOpen: await flag(page, "unit-open"),
    };
  }
  await fingers.tap([20, 120]);
  await wait(300);
  const cleared = (await selection(page)).length === 0;
  const box: [Point, Point] = [
    [150, 60],
    [700, 300],
  ];
  await fingers.doubleTapDrag(box[0], box[1]);
  await wait(300);
  return { tapped, emptyTapClears: cleared, boxSelected: (await selection(page)).length };
}

// The minimap starts open; its handle over its corner closes and opens it.
async function minimapPanel(page: Page, fingers: Fingers) {
  const openAtStart = await flag(page, "minimap-open");
  await fingers.tap(await centreOf(page, "#minimap-handle"));
  await wait(200);
  const handleCloses = !(await flag(page, "minimap-open"));
  await fingers.tap(await centreOf(page, "#minimap-handle"));
  await wait(200);
  const opened = await flag(page, "minimap-open");
  const before = await camera(page);
  const box = await page.locator("#minimap").boundingBox();
  let moved = false;
  if (box) {
    await fingers.tap([box.x + box.width * 0.8, box.y + box.height * 0.8]);
    await wait(500);
    const after = await camera(page);
    moved = Math.hypot(after.x - before.x, after.z - before.z) > 10;
  }
  const beforeOutside = await camera(page);
  await fingers.tap([600, 250]);
  await wait(200);
  const afterOutside = await camera(page);
  return {
    openAtStart,
    handleCloses,
    opened,
    tapMovesCamera: moved,
    // the minimap stays open: a tap on the map is a tap on the map
    outsideTapLeavesMinimap: await flag(page, "minimap-open"),
    outsideTapLeavesCamera:
      beforeOutside.x === afterOutside.x && beforeOutside.z === afterOutside.z,
  };
}

// The player overview starts open; its handle closes and opens it; a
// tap on a row expands it in place and a second tap collapses it.
async function playersPanel(page: Page, fingers: Fingers) {
  const openAtStart = await flag(page, "players-open");
  await fingers.tap(await centreOf(page, "#players .handle"));
  await wait(200);
  const handleCloses = !(await flag(page, "players-open"));
  await fingers.tap(await centreOf(page, "#players .handle"));
  await wait(400);
  const opened = await flag(page, "players-open");
  const before = await camera(page);
  const panel = await page.locator("#players").boundingBox();
  if (panel)
    await fingers.drag(
      [panel.x + panel.width / 2, panel.y + 20],
      [panel.x + panel.width / 2 - 80, panel.y + 60],
    );
  await wait(200);
  const after = await camera(page);
  await fingers.tap(await centreOf(page, "#players .player"));
  await wait(400);
  const expanded = await page.locator("#players .more").isVisible();
  const detailText = expanded ? ((await page.locator("#players .more").textContent()) ?? "") : "";
  await fingers.tap(await centreOf(page, "#players .player"));
  await wait(400);
  const collapsedAgain = !(await page.locator("#players .more").isVisible());
  return {
    openAtStart,
    handleCloses,
    opened,
    dragOnPanelLeavesCamera: before.x === after.x && before.z === after.z,
    expanded,
    detailText: detailText.replace(/\s+/g, " ").slice(0, 120),
    collapsedAgain,
  };
}

async function gearMenu(page: Page, fingers: Fingers) {
  await fingers.tap([420, 200]); // show the bar
  await wait(300);
  await fingers.tap(await centreOf(page, "#bar .gear"));
  await wait(200);
  const opened = await page.locator("#bar-menu").isVisible();
  await fingers.tap(await centreOf(page, '#bar-menu button:text-is("×4")'));
  const speed = await page
    .waitForFunction(() => globalThis.ui.viewer.playback.wantedSpeed === 4, null, {
      timeout: 10_000,
    })
    .then(() => 4)
    .catch(() => page.evaluate(() => globalThis.ui.viewer.playback.wantedSpeed));
  await fingers.tap(await centreOf(page, "#bar .gear"));
  await wait(200);
  return { opened, speedAfterTap: speed, closed: !(await page.locator("#bar-menu").isVisible()) };
}

async function barHides(page: Page, fingers: Fingers) {
  await page.evaluate(() => globalThis.ui.viewer.setPlayback({ speed: 1, paused: false }));
  await fingers.tap([20, 120]);
  await wait(500);
  const shownAfterTap = (await attr(page, "bar")) === "shown";
  await wait(3500);
  const hiddenAfterIdle = (await attr(page, "bar")) === "hidden";
  await fingers.tap([420, PHONE.height - 6]);
  await wait(300);
  return { shownAfterTap, hiddenAfterIdle, edgeTapShows: (await attr(page, "bar")) === "shown" };
}

async function scrubs(page: Page, fingers: Fingers) {
  // paused, so that only the seek can bring the new time; the bar shown first
  await page.evaluate(() => globalThis.ui.viewer.setPlayback({ speed: 1, paused: true }));
  await page.waitForFunction(() => globalThis.ui.viewer.playback.paused, null, {
    timeout: 10_000,
  });
  await fingers.tap([20, 120]);
  await page.waitForFunction(() => document.documentElement.dataset.bar === "shown", null, {
    timeout: 10_000,
  });
  await wait(400);
  const track = await page.locator("#bar .track").boundingBox();
  if (!track) return { error: "no track" };
  const last = await page.evaluate(() => globalThis.ui.ui.ctx.transport.last);
  const y = track.y + track.height / 2;
  const doneBefore = await page.evaluate(() => globalThis.ui.ui.ctx.bar.queue.done);
  await fingers.drag([track.x + track.width * 0.1, y], [track.x + track.width * 0.6, y], 25);
  const released = Date.now();
  const target = Math.round(0.6 * last);
  await page.waitForFunction((t) => Math.abs(globalThis.ui.viewer.units.frame - t) < 120, target, {
    timeout: 60_000,
  });
  const firstFrameMs = Date.now() - released;
  await page.waitForFunction(() => globalThis.ui.ui.ctx.bar.queue.running === null, null, {
    timeout: 30_000,
  });
  const seeks = (await page.evaluate(() => globalThis.ui.ui.ctx.bar.queue.done)) - doneBefore;
  return { target, releaseToFirstFrameMs: firstFrameMs, seeksWhileDragging: seeks, doneBefore };
}

async function rates(page: Page, fingers: Fingers) {
  const panning = await frameRate(page, async () => {
    for (let i = 0; i < 3; i++) {
      await fingers.move([[300, 200]], [[550, 220]], 30);
      await fingers.move([[550, 220]], [[300, 200]], 30);
    }
  });
  const pinching = await frameRate(page, async () => {
    for (let i = 0; i < 3; i++) {
      await fingers.pinch([420, 200], 80, 300, 30);
      await fingers.pinch([420, 200], 300, 80, 30);
    }
  });
  const memory = await page.evaluate(() => {
    const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    return m ? { jsHeapUsedMB: Math.round(m.usedJSHeapSize / 1e6) } : null;
  });
  return { panning, pinching, memory };
}

export async function touchChecks(
  page: Page,
  cdp: CDPSession,
  shot: (name: string) => Promise<void>,
  only: Set<string> | null = null,
): Promise<Result> {
  const fingers = new Fingers(cdp);
  const out: Result = {
    layout: await attr(page, "layout"),
    coarse: await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
  };
  const step = async (name: string, check: () => Promise<unknown>) => {
    if (only && !only.has(name)) return;
    console.error(`touch: ${name}`);
    try {
      out[name] = await check();
    } catch (error) {
      out[name] = { error: error instanceof Error ? error.message : String(error) };
    }
  };
  await zoomIn(page);
  await step("pan", () => panKeepsGround(page, fingers));
  await step("pinch", () => pinchZooms(page, fingers));
  await step("doubleTap", () => doubleTapZooms(page, fingers));
  await seekAndFit(page, 6000);
  await step("select", () => tapsSelect(page, fingers));
  await shot("phone-selected");
  await step("minimap", () => minimapPanel(page, fingers));
  await step("players", () => playersPanel(page, fingers));
  await step("gear", () => gearMenu(page, fingers));
  await step("scroll", () => panelsScroll(page, fingers));
  await step("bar", () => barHides(page, fingers));
  await shot("phone-bar");
  await step("scrub", () => scrubs(page, fingers));
  await step("rates", () => rates(page, fingers));
  return out;
}

// Opens every panel, and the gear's menu, a player's expanded row or the chat view when asked
// (through their own buttons and calls, as a tap would).
async function openAll(
  page: Page,
  { menu, detail, chat = false }: { menu: boolean; detail: boolean; chat?: boolean },
) {
  const state = await page.evaluate(
    async ({ menu, detail, chat }) => {
      const root = document.documentElement;
      const { ui } = globalThis.ui;
      for (const p of ["minimap", "players", "unit"]) ui.ctx.panels[p].set(true);
      const bar = ui.ctx.bar;
      bar.poke();
      if (bar.ui.menu.hidden === menu) bar.ui.gear.click();
      if (detail) {
        const team =
          ui.ctx
            .world()
            .teams.find((t: { present: boolean; gaia: boolean }) => t.present && !t.gaia)?.id ?? 0;
        ui.ctx.players.expanded = team; // a player's row expanded in place
      } else ui.ctx.players.expanded = null;
      ui.ctx.chat.set(chat);
      // the bar shows on its next animation frame (slow in software rendering)
      for (let i = 0; i < 50 && root.dataset.bar !== "shown"; i++)
        await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 400));
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
      return { bar: root.dataset.bar, menuShown: !bar.ui.menu.hidden };
    },
    { menu, detail, chat },
  );
  return state;
}

// sizes: every size, or (the engine viewer: computers only) those with a mouse.
export async function layoutChecks(
  page: Page,
  cdp: CDPSession,
  shot: (name: string) => Promise<void>,
  scale?: number,
  sizes: "all" | "mouse" = "all",
): Promise<Result> {
  const out: Result[] = [];
  const barStates: unknown[] = [];
  await page.evaluate(() => {
    const { viewer, hud } = globalThis.ui;
    const id = viewer.units.ids()[0];
    if (id !== undefined) hud.select([id]);
  });
  for (const screen of SIZES.filter((s) => sizes === "all" || !s.touch)) {
    await emulate(page, cdp, { ...screen, scale: screen.touch ? scale : 1 });
    await wait(500);
    const states: Record<string, Problem[]> = {};
    for (const [label, open] of [
      ["default", null],
      ["panels open", { menu: false, detail: false }],
      ["menu open", { menu: true, detail: false }],
      ["detail open", { menu: false, detail: true }],
      ["chat open", { menu: false, detail: false, chat: true }],
    ] as const) {
      if (open) barStates.push({ screen: screen.width, label, ...(await openAll(page, open)) });
      const samples = await page.evaluate(sampleControls, CLOSERS);
      states[label] = verdict(samples, screen.touch ? 44 : 16);
      if (label === "panels open") await shot(`layout-${screen.width}x${screen.height}`);
    }
    await openAll(page, { menu: false, detail: false });
    out.push({ screen, layout: await attr(page, "layout"), problems: states });
  }
  if (sizes === "mouse") return { sizes: out, barStates };
  await emulate(page, cdp, { ...PHONE, scale });
  return { sizes: out, barStates };
}

// The mouse goes from the sound button up to the volume slider and clicks its top: the slider
// stayed open on the way (the graph strip over the bar once took the pointer in the gap) and the
// click set the volume to its top without muting.
async function volumeReachable(page: Page): Promise<boolean> {
  const button = await page.locator("#bar .sound-group button.sound").boundingBox();
  if (!button) return false;
  const x = button.x + button.width / 2;
  await page.mouse.move(x, button.y + button.height / 2);
  await page.mouse.move(x, button.y - 150, { steps: 30 });
  const slider = await page.locator("#bar .volume-level").boundingBox();
  if (!slider) return false;
  await page.mouse.click(x, slider.y + 4);
  const level = await page.locator("#bar .volume-level").inputValue();
  const muted = await page.locator("#bar .sound").getAttribute("aria-pressed");
  await page.mouse.move(10, 10);
  return level === "100" && muted === "false";
}

export async function desktopChecks(page: Page): Promise<Result> {
  const mouse = page.mouse;
  const before = await camera(page);
  await mouse.move(700, 400);
  await mouse.down({ button: "middle" });
  await mouse.move(500, 300, { steps: 10 });
  await mouse.up({ button: "middle" });
  const panned = await camera(page);
  await mouse.wheel(0, -400);
  await wait(200);
  const zoomed = await camera(page);
  const paused0 = await page.evaluate(() => globalThis.ui.viewer.playback.paused);
  await page.keyboard.press(" ");
  const spaceToggledPause = await page
    .waitForFunction((p) => globalThis.ui.viewer.playback.paused !== p, paused0, {
      timeout: 10_000,
    })
    .then(() => true)
    .catch(() => false);
  await page.keyboard.press(" ");
  await page.keyboard.down("d");
  const keyPans = await page
    .waitForFunction((x) => globalThis.ui.viewer.camera.target[0] !== x, zoomed.x, {
      timeout: 10_000,
    })
    .then(() => true)
    .catch(() => false);
  await page.keyboard.up("d");
  await seekAndFit(page, 6000);
  const unit = await unitOnScreen(page);
  let clicked: number[] = [];
  if (unit) {
    await mouse.click(unit.at[0], unit.at[1]);
    await wait(300);
    clicked = await selection(page);
  }
  await mouse.move(10, 10);
  await mouse.move(20, 20);
  const barShownOnMove = (await attr(page, "bar")) === "shown";
  return {
    layout: await attr(page, "layout"),
    volumeReachable: await volumeReachable(page),
    middleDragPans: Math.hypot(panned.x - before.x, panned.z - before.z) > 1,
    wheelZooms: zoomed.distance < panned.distance,
    spaceToggledPause,
    keyPans,
    clickSelects: unit ? clicked.includes(unit.id) : "no unit on screen",
    barShownOnMove,
  };
}
