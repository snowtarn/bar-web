// The engine's thread count as a setting remembered on this device: "auto" (nothing kept) or a
// whole number from 1. Every engine page reads it (player/replay/workers.mjs).

import { remember, stored } from "./settings-store.mjs";

const KEY = "workers";
const COUNTS = [1, 2, 3, 4, 6, 8, 12, 16];

// Undefined for "auto", null for anything that is not a count.
export function countOf(text) {
  if (text === "auto") return undefined;
  const count = Number(text);
  return text !== "" && Number.isInteger(count) && count >= 1 ? count : null;
}

// Undefined for the page's rule.
export function rememberedWorkers(storage) {
  return countOf(stored(KEY, storage)) ?? undefined;
}

export function workerChoice(storage) {
  const count = rememberedWorkers(storage);
  return count === undefined ? "auto" : String(count);
}

export function rememberWorkerChoice(choice, storage) {
  remember(KEY, choice === "auto" ? null : choice, storage);
}

export function workerChoices(cores) {
  return ["auto", ...COUNTS.filter((n) => n <= Math.max(cores, 1)).map(String)];
}
