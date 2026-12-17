// Full screen only from the bar's button; nothing enters it by itself or locks the orientation.
// Safari on iPhone has no Fullscreen API for a page, and an installed app has no browser bars:
// neither gets the button.

export function fullscreenSupported(doc = document) {
  const e = doc.documentElement;
  return (
    Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
    Boolean(e.requestFullscreen || e.webkitRequestFullscreen)
  );
}

export function isFullscreen(doc = document) {
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function installedApp(win = globalThis) {
  const mode = (m) => win.matchMedia?.(`(display-mode: ${m})`).matches === true;
  return mode("fullscreen") || mode("standalone") || win.navigator?.standalone === true;
}

export function offersFullscreen({ supported, installed }) {
  return supported && !installed;
}

export function fullscreenLook(on) {
  return on
    ? { icon: "fullscreen-exit", says: "Leave full screen" }
    : { icon: "fullscreen", says: "Full screen" };
}

async function enterFullscreen(doc) {
  const e = doc.documentElement;
  const request = e.requestFullscreen?.bind(e) ?? e.webkitRequestFullscreen?.bind(e);
  await request?.({ navigationUI: "hide" });
}

async function leaveFullscreen(doc) {
  const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
  if (exit && isFullscreen(doc)) await exit();
}

// Returns whether the page is in full screen afterwards: the browser may refuse.
export async function toggleFullscreen(doc = document) {
  try {
    if (isFullscreen(doc)) await leaveFullscreen(doc);
    else await enterFullscreen(doc);
  } catch {
    // refused: no tap behind it, or a policy
  }
  return isFullscreen(doc);
}

// Also fires on the system's back gesture and Escape.
export function onFullscreenChange(onChange, doc = document) {
  const changed = () => onChange(isFullscreen(doc));
  doc.addEventListener("fullscreenchange", changed);
  doc.addEventListener("webkitfullscreenchange", changed);
}
