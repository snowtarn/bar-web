import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_WAIT_MS, activeFeatures, attachHost, createHost } from "./host.mjs";
import { feature } from "./manifest.mjs";

const where = { mode: "skirmish", device: "desktop", offers: ["orders"] };

// A feature that takes what `takes` says and writes what it hears into `heard`.
function recorder(id, heard, { takes = {}, ...manifest } = {}) {
  const hear = (what, taken = false) => {
    heard.push(what);
    return taken;
  };
  return feature({
    id,
    modes: ["skirmish"],
    devices: ["desktop"],
    ...manifest,
    create: () => ({
      pointerDown: () => hear(`${id} down`, takes.pointer),
      pointerUp: () => heard.push(`${id} up`),
      pointerCancel: () => heard.push(`${id} cancel`),
      keyDown: () => hear(`${id} key`, takes.key),
      actions: Object.fromEntries(
        (manifest.actions ?? []).map((a) => [a, (args) => heard.push(`${id} ${a} ${args}`)]),
      ),
    }),
  });
}

const ids = (features, at = where) => activeFeatures(features, at).map((f) => f.id);

test("the host runs the features for the mode and device whose needs are offered", () => {
  const features = [
    recorder("a", []),
    recorder("replay-only", [], { modes: ["replay"] }),
    recorder("phone-only", [], { devices: ["phone"] }),
    recorder("needs-lua", [], { needs: ["luaData"] }),
  ];
  assert.deepEqual(ids(features), ["a"]);
});

test("a player's choice turns a feature on or off over its default", () => {
  const features = [recorder("on", []), recorder("off", [], { defaultOn: false })];
  assert.deepEqual(ids(features), ["on"]);
  assert.deepEqual(ids(features, { ...where, choices: { on: false, off: true } }), ["off"]);
});

test("input goes by priority, and the feature that takes a press gets its end alone", () => {
  const heard = [];
  const host = createHost(
    [
      recorder("low", heard),
      recorder("high", heard, { priority: 2 }),
      recorder("middle", heard, { priority: 1, takes: { pointer: true } }),
    ],
    where,
  );
  assert.equal(host.pointerDown({}), true);
  host.pointerUp({});
  assert.deepEqual(heard, ["high down", "middle down", "middle up"]);
});

test("a key no feature takes is left to the page", () => {
  const heard = [];
  const host = createHost([recorder("a", heard), recorder("b", heard)], where);
  assert.equal(host.keyDown({}), false);
  assert.deepEqual(heard, ["a key", "b key"]);
});

test("an action is carried out by the feature that provides it, and only then", () => {
  const heard = [];
  const host = createHost([recorder("orders", heard, { actions: ["stop"] })], where);
  assert.equal(host.provides("stop"), true);
  assert.equal(host.run("stop", "x"), true);
  assert.equal(host.run("group", "1"), false);
  assert.deepEqual(heard, ["orders stop x"]);
});

test("a feature that lists an action it does not carry out is refused", () => {
  const broken = feature({
    id: "b",
    modes: ["skirmish"],
    devices: ["desktop"],
    actions: ["stop"],
    create: () => ({}),
  });
  assert.throws(() => createHost([broken], where), /lists the action stop/);
});

test("a key a feature takes is kept from the page's other listeners", () => {
  const keys = new EventTarget();
  const canvas = new EventTarget();
  const host = createHost([recorder("k", [], { takes: { key: true } })], where);
  attachHost(host, canvas, keys);
  let pageHeard = false;
  keys.addEventListener("keydown", () => {
    pageHeard = true;
  });
  const event = new Event("keydown", { cancelable: true });
  keys.dispatchEvent(event);
  assert.equal(pageHeard, false);
  assert.equal(event.defaultPrevented, true);
});

test("a key's release a feature takes is kept from the page's other listeners", () => {
  const keys = new EventTarget();
  const host = createHost([{ ...recorder("k", []), create: () => ({ keyUp: () => true }) }], where);
  attachHost(host, new EventTarget(), keys);
  let pageHeard = false;
  keys.addEventListener("keyup", () => {
    pageHeard = true;
  });
  keys.dispatchEvent(new Event("keyup", { cancelable: true }));
  assert.equal(pageHeard, false);
});

// A host with one feature that takes every press, attached to a fake canvas and window; `heard`
// gets what the feature hears, `captured` the pointers the canvas captured.
// `wait()` runs the timers the host set.
function attached() {
  const heard = [];
  const captured = [];
  const timers = [];
  const canvas = Object.assign(new EventTarget(), { setPointerCapture: (id) => captured.push(id) });
  const window = new EventTarget();
  const host = createHost([recorder("f", heard, { takes: { pointer: true } })], where);
  attachHost(host, canvas, window, { setTimeout: (fn) => timers.push(fn) });
  const pointer = (type, extra = {}) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 7, ...extra }));
  const wait = () => {
    for (const fn of timers.splice(0)) fn();
  };
  return { host, heard, captured, canvas, window, pointer, wait };
}

// The capture lost as the button lets go (no button held any more).
const RELEASED = { buttons: 0 };

test("a press taken keeps the pointer and ends with its release", () => {
  const { host, heard, captured, pointer } = attached();
  pointer("pointerdown");
  pointer("pointerup");
  pointer("lostpointercapture"); // follows every release
  assert.deepEqual(captured, [7]);
  assert.deepEqual(heard, ["f down", "f up"]);
  assert.deepEqual(host.presses().taken, { f: 1 });
});

test("a press whose release never comes is cancelled, whatever lost it", () => {
  const losses = {
    "capture-lost": ({ pointer }) => pointer("lostpointercapture"),
    blur: ({ window }) => window.dispatchEvent(new Event("blur")),
    cancel: ({ pointer }) => pointer("pointercancel"),
    "new-press": ({ pointer }) => pointer("pointerdown"),
  };
  for (const [why, lose] of Object.entries(losses)) {
    const ctx = attached();
    ctx.pointer("pointerdown");
    lose(ctx);
    ctx.pointer("pointerup"); // a late release reaches nobody, or the new press
    assert.equal(ctx.heard.filter((h) => h === "f cancel").length, 1, why);
    assert.deepEqual(ctx.host.presses().cancelled, { [why]: 1 }, why);
  }
});

test("a release whose lost capture comes first still ends the press", () => {
  const { host, heard, pointer, wait } = attached();
  pointer("pointerdown");
  pointer("lostpointercapture", RELEASED);
  pointer("pointerup");
  wait();
  assert.deepEqual(heard, ["f down", "f up"]);
  assert.deepEqual(host.presses().cancelled, {});
});

test("a capture lost as the button lets go, with no release after it, cancels the press", () => {
  const { host, heard, pointer, wait } = attached();
  pointer("pointerdown");
  pointer("lostpointercapture", RELEASED);
  wait();
  assert.deepEqual(heard, ["f down", "f cancel"]);
  assert.deepEqual(host.presses().cancelled, { "capture-lost": 1 });
});

test("a capture lost as the button lets go does not cancel the next press", () => {
  const { heard, pointer, wait } = attached();
  pointer("pointerdown");
  pointer("lostpointercapture", RELEASED);
  pointer("pointerup");
  pointer("pointerdown");
  wait();
  assert.deepEqual(heard, ["f down", "f up", "f down"]);
});

test("a press is over even when its feature fails at the release", () => {
  const heard = [];
  let fail = true;
  const failing = feature({
    id: "f",
    modes: ["skirmish"],
    devices: ["desktop"],
    create: () => ({
      pointerDown: () => true,
      pointerUp: () => {
        if (fail) throw new Error("broken");
        heard.push("up");
      },
      pointerCancel: () => heard.push("cancel"),
    }),
  });
  const host = createHost([failing], where);
  host.pointerDown({});
  assert.throws(() => host.pointerUp({}), /broken/);
  fail = false;
  host.pointerDown({}); // nothing left to cancel
  host.pointerUp({});
  assert.deepEqual(heard, ["up"]);
});

test("presses no feature takes are counted", () => {
  const host = createHost([recorder("a", [])], where);
  host.pointerDown({});
  assert.equal(host.presses().untaken, 1);
});

// ---- BAR's panels first ----

// A host with the panels (they answer each press when told: answer(taken)), a world feature
// that takes every press, and what both hear; `later` runs the timers the host set.
function withPanels({ canAsk = true } = {}) {
  const heard = [];
  const pending = [];
  const panels = feature({
    id: "panels",
    modes: ["skirmish"],
    devices: ["desktop"],
    priority: 30,
    create: () => ({
      askPress: (e) => {
        heard.push(`ask ${e.at}`);
        if (!canAsk) return null;
        return new Promise((resolve) => pending.push(resolve));
      },
      endPress: (e) => heard.push(`end ${e.at}`),
    }),
  });
  const world = feature({
    id: "world",
    modes: ["skirmish"],
    devices: ["desktop"],
    create: () => ({
      pointerDown: (e) => heard.push(`world down ${e.at}`) > 0,
      pointerMove: (e) => heard.push(`world move ${e.at}`),
      pointerUp: (e) => heard.push(`world up ${e.at}`),
      pointerCancel: () => heard.push("world cancel"),
    }),
  });
  const timers = [];
  let clock = 0;
  const host = createHost(
    [panels, world],
    where,
    {},
    {
      now: () => clock,
      setTimeout: (fn, ms) => timers.push([fn, ms]),
    },
  );
  const answer = async (taken) => {
    pending.shift()(taken);
    await Promise.resolve(); // the host hears it on the next microtask
    await Promise.resolve();
  };
  const later = (ms) => {
    clock += ms;
    for (const [fn] of timers.splice(0)) fn();
  };
  const tick = (ms) => {
    clock += ms;
  };
  return { host, heard, answer, later, tick };
}

const ev = (at) => ({ at });

test("a press goes to the panels first and, at once, to the world's feature", () => {
  const { host, heard } = withPanels();
  assert.equal(host.pointerDown(ev(1)), true);
  host.pointerMove(ev(2));
  assert.deepEqual(heard, ["ask 1", "world down 1", "world move 2"]);
});

test("a press the panels took is cancelled for the world: its drag and release are LuaUI's", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev(1));
  await answer(true);
  host.pointerMove(ev(2));
  host.pointerUp(ev(3));
  assert.deepEqual(heard, ["ask 1", "world down 1", "world cancel", "end 3"]);
  assert.equal(host.presses().panels, 1);
  assert.deepEqual(host.presses().taken, {});
});

test("a press the panels did not take is the world's, its release at once", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev(1));
  await answer(false);
  host.pointerUp(ev(2));
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2", "world up 2"]);
  assert.deepEqual(host.presses().taken, { world: 1 });
  assert.equal(host.presses().held.count, 0, "nothing waited");
});

test("a release before the answer waits for it; the world's then hears it", async () => {
  const { host, heard, answer, tick } = withPanels();
  host.pointerDown(ev(1));
  host.pointerUp(ev(2));
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2"], "held");
  tick(12);
  await answer(false);
  assert.deepEqual(heard.slice(3), ["world up 2"]);
  assert.deepEqual(host.presses().held, { count: 1, totalMs: 12, maxMs: 12 });
});

test("a release that waits for a press the panels took never reaches the world", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev(1));
  host.pointerUp(ev(2));
  await answer(true);
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2", "world cancel"]);
});

test("events after a waiting release wait behind it, in order", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev(1));
  host.pointerUp(ev(2));
  assert.equal(host.pointerDown(ev(3)), true, "the next press keeps the pointer");
  host.pointerMove(ev(4));
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2"]);
  await answer(false);
  assert.deepEqual(heard.slice(3), ["world up 2", "ask 3", "world down 3", "world move 4"]);
});

test("a press with no answer in time is the world's", () => {
  const { host, heard, later } = withPanels();
  host.pointerDown(ev(1));
  host.pointerUp(ev(2));
  later(ANSWER_WAIT_MS);
  assert.deepEqual(heard.slice(3), ["world up 2"]);
  assert.equal(host.presses().unanswered, 1);
});

test("a press the panels could not be asked is the world's at once", () => {
  const { host, heard } = withPanels({ canAsk: false });
  host.pointerDown(ev(1));
  host.pointerUp(ev(2));
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2", "world up 2"]);
});

test("a press cancelled before its answer ends for the panels and the world alike", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev(1));
  host.pointerCancel(ev(2), "blur");
  await answer(true); // too late: the press is over
  assert.deepEqual(heard, ["ask 1", "world down 1", "end 2", "world cancel"]);
  assert.deepEqual(host.presses().cancelled, { blur: 1 });
});

test("a drag that starts in the world stays the world's wherever it ends", async () => {
  const { host, heard, answer } = withPanels();
  host.pointerDown(ev("ground"));
  await answer(false);
  host.pointerMove(ev("over a panel"));
  host.pointerUp(ev("over a panel"));
  assert.deepEqual(heard.slice(2), [
    "world move over a panel",
    "end over a panel",
    "world up over a panel",
  ]);
});

test("a touch is not the mouse: the canvas's touch events do not reach the features", () => {
  const { heard, captured, canvas } = attached();
  for (const type of ["pointerdown", "pointermove", "pointerup"])
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 7, pointerType: "touch" }));
  assert.deepEqual([heard, captured], [[], []]);
});
