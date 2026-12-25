// Where the interface says what the viewer did, without knowing whether anyone listens.
// Names and fields are the catalogue's. Controls need no call: actions.mjs observes `data-event`.

import { uiReadyEvent } from "./events.mjs";

let sink = null;
const EARLY = 20; // events kept from before the reporter listens (it loads once the site's
const early = []; // configuration is known), given to it when it does

export function listenTo(next) {
  sink = next;
  if (sink) for (const [name, fields] of early.splice(0)) sink(name, fields);
}

export function track(name, fields = {}) {
  if (sink) sink(name, fields);
  else if (early.length < EARLY) early.push([name, fields]);
}

// The page takes input: told once per page load, in milliseconds since navigation start.
let uiReadyTold = false;

export function trackUiReady(now = performance.now()) {
  if (uiReadyTold) return;
  uiReadyTold = true;
  const { name, ...fields } = uiReadyEvent(now);
  track(name, fields);
}

// A seek to the second it is at already (a link's start placed again) is not tracked. Without
// `via` the reporter tells it from the input just before.
export function trackedSeek(seek, { from, to, via }, now = () => performance.now()) {
  const start = now();
  const done = Promise.resolve(seek());
  const [a, b] = [Math.round(from), Math.round(to)];
  const tell = () => track("seek", { from: a, to: b, ms: Math.round(now() - start), via });
  if (a !== b) done.then(tell, () => {});
  return done;
}

// Errors the page catches itself (a worker's, an engine's that stopped).
let errorSink = null;

export function listenToErrors(next) {
  errorSink = next;
}

// `extra`: fields of the place ({worker: "sim"}).
export function trackError(kind, thrown, extra = {}) {
  errorSink?.(kind, thrown, extra);
}

// The load step ("recording", "engine-start", ...) for the errors' context
// (player/replay/loading.mjs).
let step = null;
let stepSink = null;

export function noteStep(next) {
  step = next;
  stepSink?.();
}

export function listenToSteps(next) {
  stepSink = next;
}

export const stepNow = () => step;

// Things measured at each heartbeat, before the batch is sent (a game's length so far).
const samples = new Set();

export function sampling(fn) {
  samples.add(fn);
  return () => samples.delete(fn);
}

export function runSamples() {
  for (const fn of samples) fn();
}
