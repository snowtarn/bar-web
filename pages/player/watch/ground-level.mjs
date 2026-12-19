// What the page knows of the device and its link for choosing the ground's texture level
// (renderer's ground-level.ts): hints, browser network hints, and the page's own download rate.

import { toldMemory } from "../../ui/engine-support.mjs";

const MIN_BYTES = 200_000; // less says nothing of the link
const MIN_SECONDS = 0.25;

function coveredMs(spans) {
  let total = 0;
  let end = -Infinity;
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, to - Math.max(from, end));
    end = Math.max(end, to);
  }
  return total;
}

// Mbit/s of the downloads in resource timing `entries`, or null when too little to tell. Cached and
// cross-origin files without sizes are left out.
export function throughputMbps(entries) {
  const sent = entries.filter((e) => e.transferSize > 0 && e.responseEnd > e.requestStart);
  const bytes = sent.reduce((n, e) => n + e.transferSize, 0);
  const seconds = coveredMs(sent.map((e) => [e.requestStart, e.responseEnd])) / 1000;
  if (bytes < MIN_BYTES || seconds < MIN_SECONDS) return null;
  return (bytes * 8) / seconds / 1e6;
}

export function networkHints(connection = navigator.connection) {
  if (!connection) return null;
  return {
    saveData: connection.saveData === true,
    effectiveType: connection.effectiveType ?? null,
    downlinkMbps: connection.downlink > 0 ? connection.downlink : null,
  };
}

export function groundDownloadBytes(list) {
  return list.files.filter((f) => f.group === "ground").reduce((n, f) => n + f.bytes, 0);
}

export function groundInputs({ viewer, list, entries = performance.getEntriesByType("resource") }) {
  return {
    memoryGb: toldMemory(navigator) ?? null,
    cores: navigator.hardwareConcurrency ?? null,
    maxTextureSize: viewer.maxTextureSize ?? null,
    network: networkHints(),
    throughputMbps: throughputMbps(entries),
    fullBytes: groundDownloadBytes(list),
  };
}

// The phone set's choice for the ground's textures at `level` (phone-textures.mjs).
export function groundChoice(level) {
  return level !== "full" ? { path: "phone", size: "half" } : { size: "full" };
}

// Judges an automatic ground again every `everyMs`, `times` times; `onUp()` loads when the level went up. Returns stop().
export function stepUpLater(stepUp, onUp, { everyMs, times, isFull, win = globalThis }) {
  let left = times;
  const timer = win.setInterval(() => {
    if (stepUp()) onUp();
    if (--left <= 0 || isFull()) win.clearInterval(timer);
  }, everyMs);
  return () => win.clearInterval(timer);
}
