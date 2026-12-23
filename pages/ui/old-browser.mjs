// A plain note for a visitor whose browser is older than the ES2023 bundles need, which
// otherwise fail without a word, and the one usage event of such a visit. Its own module script,
// built for ES2017 (site/site-bundle.ts) so that it runs where the bundles cannot. Only library
// functions of 2017 here (so `window`, not `globalThis`).

import { browserStorage } from "../shared/storage.mjs";
import { tellOldBrowser } from "../usage/old-browser-visit.mjs";

// What the bundles need of the browser's library (Chrome 110, Safari 16, Firefox 115 have it).
const NEEDED = [
  (scope) => typeof scope.structuredClone === "function",
  (scope) => typeof scope.Object.hasOwn === "function",
  (scope) => typeof scope.Array.prototype.findLast === "function",
  (scope) => typeof scope.Array.prototype.toSorted === "function",
];

export function tooOld(scope) {
  return NEEDED.some((has) => !has(scope));
}

// On an iPhone or iPad every browser is Safari underneath, so only updating helps.
export function advice(userAgent, touchPoints) {
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  const safari = /Safari\//.test(userAgent) && !/Chrome\/|Chromium\/|Edg\//.test(userAgent);
  const first = "This browser is too old for this site.";
  if (ios) return `${first} Please update Safari.`;
  if (safari) return `${first} Please update Safari, or use a recent version of Chrome or Firefox.`;
  return `${first} Please update your browser, or use a recent version of Chrome or Firefox.`;
}

function show(text) {
  const note = document.createElement("div");
  note.id = "old-browser";
  note.setAttribute("role", "alert");
  note.textContent = text;
  const style = note.style;
  style.position = "relative"; // first in the page, above what it would cover
  style.zIndex = "1000";
  style.padding = "14px 18px";
  style.font = "15px/1.45 system-ui, sans-serif";
  style.color = "#fff";
  style.background = "#8a3b12";
  style.textAlign = "center";
  document.body.insertBefore(note, document.body.firstChild);
}

if (typeof document !== "undefined" && tooOld(window)) {
  show(advice(navigator.userAgent, navigator.maxTouchPoints || 0));
  tellOldBrowser(window, browserStorage(window));
}
