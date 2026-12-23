import assert from "node:assert/strict";
import { test } from "node:test";
import { bottomOfLabels, mountSpeedControl, speedText, stepSpeed } from "./speed-control.mjs";

test("a step goes to the next speed, and stops at the slowest and the fastest", () => {
  assert.equal(stepSpeed(1, 1), 2);
  assert.equal(stepSpeed(1, -1), 0.5);
  assert.equal(stepSpeed(0.5, -1), 0.5);
  assert.equal(stepSpeed(5, 1), 5);
});

test("a speed between the steps steps from the nearest one", () => {
  assert.equal(stepSpeed(1.2, 1), 2);
  assert.equal(stepSpeed(2.9, -1), 2);
});

test("a speed shows as a factor", () => {
  assert.equal(speedText(1), "×1");
  assert.equal(speedText(0.5), "×0.5");
});

test("the bar goes under the lowest label of BAR's buttons, nowhere without them", () => {
  const labels = [
    { panel: "gui_top_bar_buttons.lua", at: [10, 12], size: 14 },
    { panel: "gui_top_bar_buttons.lua", at: [60, 14], size: 14 },
    { panel: "gui_chat.lua", at: [0, 400], size: 14 },
  ];
  assert.equal(bottomOfLabels(labels, "gui_top_bar_buttons.lua"), 28);
  assert.equal(bottomOfLabels(labels.slice(2), "gui_top_bar_buttons.lua"), null);
});

test("the question after Quit does not push the bar down the screen", () => {
  const button = { panel: "top", at: [1409, 14], size: 14 };
  const question = { panel: "top", at: [550, 382], size: 14 };
  assert.equal(bottomOfLabels([button, question], "top"), 28);
});

// A stand-in for the few DOM calls the bar makes.
class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    this.style = {};
    this.disabled = false;
    this.textContent = "";
    this.classList = { add() {} };
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  remove() {}
}

// The bar mounted over a viewer whose playback is `playback`; the requests it sends.
function mounted(playback, frameInfo = null) {
  const doc = { createElement: (tag) => new FakeElement(tag) };
  const root = Object.assign(new FakeElement("body"), { ownerDocument: doc });
  const asked = [];
  const viewer = { playback, setPlayback: (request) => asked.push(request) };
  let frame = () => {};
  const win = { requestAnimationFrame: (next) => (frame = next), setInterval: () => 0 };
  mountSpeedControl({ root, viewer, win, frameInfo });
  const bar = root.children[0];
  const byLabel = (label) => bar.children.find((c) => c.attributes["aria-label"] === label);
  const click = (label) => byLabel(label).listeners.click();
  return { asked, bar, byLabel, click, drawFrame: () => frame() };
}

test("Pause asks for the game paused at its speed, Resume for it running", () => {
  const running = mounted({ paused: false, wantedSpeed: 1 });
  running.click("Pause or resume");
  assert.deepEqual(running.asked, [{ speed: 0, paused: true }]);
  const paused = mounted({ paused: true, wantedSpeed: 1 });
  assert.equal(paused.byLabel("Pause or resume").textContent, "Resume");
  paused.click("Pause or resume");
  assert.deepEqual(paused.asked, [{ speed: 0, paused: false }]);
});

test("Faster and Slower ask for the next speed, keeping a pause", () => {
  const { asked, click } = mounted({ paused: true, wantedSpeed: 2 });
  click("Faster");
  click("Slower");
  assert.deepEqual(asked, [
    { speed: 3, paused: true },
    { speed: 1, paused: true },
  ]);
});

test("the bar shows the speed, and Faster is off at the fastest", () => {
  const { bar, byLabel } = mounted({ paused: false, wantedSpeed: 5 });
  assert.ok(bar.children.some((c) => c.textContent === "×5"));
  assert.equal(byLabel("Faster").disabled, true);
  assert.equal(byLabel("Slower").disabled, false);
});

test("the bar is written again only when the playback changed", () => {
  const playback = { paused: false, wantedSpeed: 1 };
  const { byLabel, drawFrame } = mounted(playback);
  const pause = byLabel("Pause or resume");
  pause.textContent = "untouched";
  drawFrame();
  assert.equal(pause.textContent, "untouched");
  playback.paused = true;
  drawFrame();
  assert.equal(pause.textContent, "Resume");
});

test("FPS switches the frame rate window and shows whether it is on", () => {
  const frameInfo = {
    on: false,
    toggle() {
      this.on = !this.on;
    },
  };
  const { byLabel, click } = mounted({ paused: false, wantedSpeed: 1 }, frameInfo);
  assert.equal(byLabel("Frame rate and times").attributes["aria-pressed"], "false");
  click("Frame rate and times");
  assert.equal(frameInfo.on, true);
});

test("without a frame rate window there is no FPS switch", () => {
  const { byLabel } = mounted({ paused: false, wantedSpeed: 1 });
  assert.equal(byLabel("Frame rate and times"), undefined);
});
