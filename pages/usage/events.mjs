// The builders of the measured events and of the page's context, sent with each batch as the
// OTLP resource. Nothing here names a player or carries replay contents.

import { isReplayId, replayIdInPath } from "../shared/replay-id.mjs";

// The mark our own test tools add to the browser's user agent (tests/browser/src/browser.ts):
// a page driven over DevTools or by a script need not say navigator.webdriver.
export const TEST_AGENT = "bar-web-test";
const NAVIGATIONS = ["navigate", "reload", "back_forward", "prerender"];
const PATH_WORD = /^[a-z][a-z0-9-]{0,23}$/;

export function replayIdOf(manifest) {
  const id = manifest?.replay?.id;
  return isReplayId(id) ? id : "";
}

export function openEvent(manifest) {
  const { last = 0, first = 0, perSecond = 30 } = manifest?.frames ?? {};
  return { name: "open", length: Math.round((last - first) / perSecond) };
}

export function round(value, places = 0) {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

// Null before enough was seen to measure it.
export function measuredMbit(buffer) {
  const mbit = buffer?.throughputMbit;
  return typeof mbit === "number" && Number.isFinite(mbit) ? round(mbit, 1) : null;
}

export function uiReadyEvent(ms) {
  return { name: "ui_ready", ms: Math.round(ms) };
}

// spent: step -> milliseconds the load waited in it (watch/load-steps.mjs STEPS)
export function firstPictureEvent(ms, buffer, spent = {}) {
  const steps = Object.entries(spent).map(([step, time]) => [`${step}_ms`, Math.round(time)]);
  return {
    name: "first_picture",
    ms: Math.round(ms),
    mbit: measuredMbit(buffer),
    ...Object.fromEntries(steps),
  };
}

// "none", "external" (which site is not sent), or the first word of this site's path.
function referrerKind(referrer, origin) {
  if (!referrer) return "none";
  let url;
  try {
    url = new URL(referrer);
  } catch {
    return "none";
  }
  if (url.origin !== origin) return "external";
  const word = url.pathname.split("/")[1] ?? "";
  if (word === "") return "root";
  return PATH_WORD.test(word) ? word : "other";
}

// The product each browser names its version after, the more telling one first: Edge and the
// like also name Chrome and Safari.
const VERSIONS = [
  /\b(?:Edg|EdgA|EdgiOS)\/(\d+)/,
  /\bOPR\/(\d+)/,
  /\bVivaldi\/(\d+)/,
  /\bSamsungBrowser\/(\d+)/,
  /\b(?:Firefox|FxiOS)\/(\d+)/,
  /(?:\b|Headless)(?:Chrome|CriOS)\/(\d+)/,
  /\bVersion\/(\d+)\S*(?: Mobile\/\S+)? Safari\//,
];

// The browser's major version, nothing else of its user agent; undefined when it names none.
export function browserMajor(userAgent = "") {
  const match = VERSIONS.map((version) => version.exec(userAgent)).find(Boolean);
  return match ? Number(match[1]) : undefined;
}

// A reload is also the browser's own after it discarded the tab.
export function entryEvent(navigation, referrer, origin, userAgent) {
  const nav = NAVIGATIONS.includes(navigation) ? navigation : "navigate";
  const from = referrerKind(referrer, origin);
  return { name: "entry", nav, from, browser_major: browserMajor(userAgent) };
}

export function connectionType(navigator) {
  const type = navigator?.connection?.effectiveType;
  return ["slow-2g", "2g", "3g", "4g"].includes(type) ? type : "unknown";
}

// From the address, so that a failed load still says which replay it was asked for.
export function replayInAddress(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return "";
  }
  const param = url.searchParams.get("replay") ?? "";
  return replayIdInPath(url.pathname) ?? (isReplayId(param) ? param : "");
}

export function drivenByTool(navigator) {
  return navigator?.webdriver === true || String(navigator?.userAgent ?? "").includes(TEST_AGENT);
}

export function initialContext(page, navigator, matchMedia, window) {
  return {
    cores: navigator.hardwareConcurrency || undefined,
    memoryGb: navigator.deviceMemory || undefined,
    pixelRatio: round(window?.devicePixelRatio ?? 1, 2),
    page,
    replay: replayInAddress(window?.location?.href),
    renderer: "none",
    profile: "unknown",
    connection: connectionType(navigator),
    input: matchMedia?.("(pointer: coarse)").matches ? "touch" : "mouse",
    automated: drivenByTool(navigator) || undefined, // our checks and agents' runs
    release: undefined, // the site's release (site.json), once the configuration is read
  };
}

export function rendererName(choice) {
  return choice?.renderer === "webgpu" ? "webgpu" : "webgl2";
}

export function profileName(name) {
  return name === "low" || name === "standard" ? name : "unknown";
}
