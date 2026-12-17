// The feature host: runs the features the mode, device and page allow, routes input to them by
// priority and carries out the page's actions through the feature that provides each.
//
// A press goes first to BAR's panels, as the engine hands it to LuaUI first, but their answer
// comes later from the engine's worker. The world's features hear the press at once and act only
// on its release; a release whose answer is still out is held, and later events queue behind it.
// A press the panels took is cancelled for the world. No answer in ANSWER_WAIT_MS: the world's.
//
// A running feature may have pointerDown/Move/Up/Cancel, askPress and endPress (the panels),
// keyDown, keyUp, actions, report and stop. A pointerDown returning true takes the press, and
// every taken press ends in exactly one of pointerUp and pointerCancel. askPress returns a
// promise of true, false or null, or null when it could not ask.

export const ANSWER_WAIT_MS = 1000;

// On by the player's `choices` ({id: boolean}) or else by default; highest priority first.
export function activeFeatures(features, { mode, device, offers = [], choices = {} }) {
  return features
    .filter((f) => f.modes.includes(mode) && f.devices.includes(device))
    .filter((f) => f.needs.every((need) => offers.includes(need)))
    .filter((f) => choices[f.id] ?? f.defaultOn)
    .sort((a, b) => b.priority - a.priority);
}

function started(manifest, context) {
  const part = manifest.create(context) ?? {};
  for (const action of manifest.actions)
    if (typeof part.actions?.[action] !== "function")
      throw new Error(`feature ${manifest.id} lists the action ${action}`);
  return { manifest, part };
}

// Press outcomes for the report. cancelled is keyed by why: cancel, capture-lost, blur, new-press.
function pressCounts() {
  return {
    taken: {},
    panels: 0,
    untaken: 0,
    cancelled: {},
    unanswered: 0,
    held: { count: 0, totalMs: 0, maxMs: 0 },
  };
}

const bump = (counts, key) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

function countHeld(held, ms) {
  held.count++;
  held.totalMs += ms;
  held.maxMs = Math.max(held.maxMs, ms);
}

export function createHost(features, where, context = {}, options = {}) {
  const {
    answerWaitMs = ANSWER_WAIT_MS,
    now = () => performance.now(),
    setTimeout = globalThis.setTimeout,
  } = options;
  let running = [];
  // {owner, verdict: "waiting" | "panels" | "world", up: the held release, upAt, down}
  let press = null;
  const queue = []; // events heard while a released press waits for its verdict
  const presses = pressCounts();
  const provider = (action) => running.find((r) => r.manifest.actions.includes(action));
  const panels = () => running.find((r) => r.part.askPress)?.part ?? null;
  const blocked = () => press?.up && press.verdict === "waiting";
  // The press is over even if the feature's end throws.
  const finish = (end, e) => {
    const taken = press?.owner;
    press = null;
    taken?.part[end]?.(e);
  };
  const countWorld = (p) => {
    if (p.owner) bump(presses.taken, p.owner.manifest.id);
    else presses.untaken++;
  };
  // taken null: no answer came.
  const decide = (p, taken) => {
    if (p !== press || p.verdict !== "waiting") return;
    if (taken === null) presses.unanswered++;
    p.verdict = taken ? "panels" : "world";
    if (taken) {
      presses.panels++;
      const owner = p.owner;
      p.owner = null;
      owner?.part.pointerCancel?.(p.down);
    } else countWorld(p);
    try {
      if (p.up) release(p);
    } finally {
      drain();
    }
  };
  const release = (p) => {
    countHeld(presses.held, now() - p.upAt);
    finish("pointerUp", p.up);
  };
  const ask = (e) => {
    const answer = panels()?.askPress(e) ?? null;
    if (answer === null) return null;
    const p = press;
    answer.then(
      (taken) => decide(p, taken),
      () => decide(p, null),
    );
    return answer;
  };
  const cancel = (e, why) => {
    if (press === null) return;
    bump(presses.cancelled, why);
    panels()?.endPress?.(e);
    finish("pointerCancel", e);
  };
  const down = (e) => {
    cancel(e, "new-press"); // a press whose end never came
    const p = { owner: null, verdict: "waiting", up: null, upAt: 0, down: e };
    press = p;
    const asked = ask(e) !== null;
    p.owner = running.find((r) => r.part.pointerDown?.(e)) ?? null;
    if (!asked) {
      p.verdict = "world";
      countWorld(p);
    }
    return asked || p.owner !== null;
  };
  const move = (e) => {
    if (press?.verdict !== "panels") press?.owner?.part.pointerMove?.(e);
  };
  const up = (e) => {
    if (press === null) return;
    panels()?.endPress?.(e);
    if (press.verdict === "world") return finish("pointerUp", e);
    if (press.verdict === "panels") return finish("pointerCancel", e);
    const p = press;
    Object.assign(p, { up: e, upAt: now() });
    setTimeout(() => decide(p, null), answerWaitMs);
  };
  const handlers = { down, move, up, cancel };
  const hear = (kind, e, why) => {
    if (blocked()) {
      queue.push([kind, e, why]);
      return kind === "down";
    }
    return handlers[kind](e, why);
  };
  const drain = () => {
    while (queue.length > 0 && !blocked()) {
      const [kind, e, why] = queue.shift();
      handlers[kind](e, why);
    }
  };
  const host = {
    get ids() {
      return running.map((r) => r.manifest.id);
    },
    part: (id) => running.find((r) => r.manifest.id === id)?.part ?? null,
    // true: the host keeps the pointer for the press.
    pointerDown: (e) => hear("down", e),
    pointerMove: (e) => hear("move", e),
    pointerUp: (e) => hear("up", e),
    pointerCancel: (e, why = "cancel") => hear("cancel", e, why),
    presses: () => structuredClone(presses),
    keyDown: (e) => running.some((r) => r.part.keyDown?.(e)),
    keyUp: (e) => running.some((r) => r.part.keyUp?.(e)),
    provides: (action) => provider(action) !== undefined,
    // false when no running feature provides `action`.
    run(action, args, keys, bindings = []) {
      const found = provider(action);
      found?.part.actions[action](args, keys, bindings);
      return found !== undefined;
    },
    report: () => ({
      ...Object.fromEntries(running.map((r) => [r.manifest.id, r.part.report?.() ?? null])),
      presses: host.presses(),
    }),
    stop() {
      for (const r of running) r.part.stop?.();
      running = [];
    },
  };
  running = activeFeatures(features, where).map((f) => started(f, { ...context, host }));
  return host;
}

// A touch is not fed: a finger is not a mouse until a page's touch gestures make it one
// (skirmish/touch-play.mjs). Keys are heard in the capture phase, so that one a feature takes
// reaches neither the camera nor the page.
export function attachHost(host, canvas, keys = globalThis, options = {}) {
  const { setTimeout = globalThis.setTimeout } = options;
  const listening = new AbortController();
  const { signal } = listening;
  const on = (target, type, heard) => target.addEventListener(type, heard, { signal });
  const onMouse = (type, heard) =>
    on(canvas, type, (e) => {
      if (e.pointerType !== "touch") heard(e);
    });
  let downs = 0; // presses heard, so that a late cancel cannot end a newer press
  on(canvas, "pointerdown", (e) => {
    downs++;
    if (e.pointerType !== "touch" && host.pointerDown(e)) capture(canvas, e.pointerId);
  });
  onMouse("pointermove", (e) => host.pointerMove(e));
  onMouse("pointerup", (e) => host.pointerUp(e));
  onMouse("pointercancel", (e) => host.pointerCancel(e, "cancel"));
  onMouse("lostpointercapture", (e) => {
    if (!releasing(e)) return host.pointerCancel(e, "capture-lost");
    const press = downs;
    setTimeout(() => {
      if (downs === press) host.pointerCancel(e, "capture-lost");
    }, RELEASE_WAIT_MS);
  });
  on(keys, "blur", (e) => host.pointerCancel(e, "blur"));
  for (const [type, heard] of [
    ["keydown", host.keyDown],
    ["keyup", host.keyUp],
  ])
    keys.addEventListener(
      type,
      (e) => {
        if (!heard(e)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { capture: true, signal },
    );
  return () => listening.abort();
}

// Chrome sometimes reports a lost capture just before the release itself, seen after a right
// click: with no button held, wait this long for the release before cancelling.
const RELEASE_WAIT_MS = 50;

const releasing = (e) => e.buttons === 0;

function capture(canvas, pointerId) {
  try {
    canvas.setPointerCapture?.(pointerId);
  } catch {
    // the press ends with the next event the canvas hears
  }
}
