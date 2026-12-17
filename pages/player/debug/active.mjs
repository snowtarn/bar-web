// The page's debug session, if any, so the settings menu can find the "debug on" mark.

let active = null;

export function setActiveDebug(debug) {
  active = debug;
}

export function debugMark() {
  return active?.mark ?? null;
}

export function debugHandle() {
  return active;
}
