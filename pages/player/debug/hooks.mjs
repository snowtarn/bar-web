// What the page reports to its debug log: each watcher returns a function that stops it.

import { cut } from "../../usage/errors.mjs";

const LEVELS = { error: "error", warn: "warn", info: "info", log: "log", debug: "log" };

function textOf(args) {
  return cut(
    args
      .map((a) =>
        a instanceof Error ? (a.stack ?? a.message) : typeof a === "string" ? a : safe(a),
      )
      .join(" "),
  );
}

function safe(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// console.log and debug only with `verbose`; everything still reaches the console.
export function watchConsole(console, log, { verbose = false } = {}) {
  const originals = {};
  for (const [method, level] of Object.entries(LEVELS)) {
    if (level === "log" && !verbose) continue;
    originals[method] = console[method];
    console[method] = (...args) => {
      log({ kind: "console", level, text: textOf(args) });
      originals[method].apply(console, args);
    };
  }
  return () => Object.assign(console, originals);
}

export function watchLongTasks(log, observe = (...args) => new PerformanceObserver(...args)) {
  const stops = [];
  for (const type of ["longtask", "long-animation-frame"]) {
    try {
      const observer = observe((list) => {
        for (const e of list.getEntries())
          log({
            kind: type === "longtask" ? "long-task" : "long-frame",
            ms: Math.round(e.duration),
            startMs: Math.round(e.startTime),
            blockingMs:
              e.blockingDuration === undefined ? undefined : Math.round(e.blockingDuration),
          });
      });
      observer.observe({ type, buffered: true });
      stops.push(() => observer.disconnect());
    } catch {
      // not in every browser
    }
  }
  return () => {
    for (const stop of stops) stop();
  };
}

export function watchLifecycle(win, doc, log) {
  const state = (what) => () => log({ kind: "lifecycle", what, visibility: doc.visibilityState });
  const events = [
    [doc, "visibilitychange", state("visibilitychange")],
    [win, "pageshow", state("pageshow")],
    [win, "pagehide", state("pagehide")],
    [doc, "freeze", state("freeze")],
    [doc, "resume", state("resume")],
    [win, "online", state("online")],
    [win, "offline", state("offline")],
  ];
  for (const [target, type, fn] of events) target.addEventListener(type, fn);
  return () => {
    for (const [target, type, fn] of events) target.removeEventListener(type, fn);
  };
}

export function watchContext(canvas, log) {
  const lost = () => log({ kind: "context", what: "lost" });
  const restored = () => log({ kind: "context", what: "restored" });
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  return () => {
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
  };
}

// Logged only when the text changes in more than its digits.
export function watchStatus(element, log) {
  let last = null;
  const read = () => {
    const text = element.textContent ?? "";
    const shape = text.replace(/[0-9.]+/g, "#");
    if (text === "" || shape === last) return;
    last = shape;
    log({ kind: "status", text: cut(text) });
  };
  const observer = new MutationObserver(read);
  observer.observe(element, { childList: true, characterData: true, subtree: true });
  read();
  return () => observer.disconnect();
}

// Chromium only.
export function memoryOf(perf) {
  const m = perf.memory;
  return m
    ? { heapUsed: m.usedJSHeapSize, heapTotal: m.totalJSHeapSize, heapLimit: m.jsHeapSizeLimit }
    : null;
}
