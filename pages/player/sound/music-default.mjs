// Whether BAR's music starts on: not on a touch screen, for a phone's data and battery, and not on
// a slow or data-saving connection, as a track is ~5 MB. Without navigator.connection, as in
// Safari and Firefox, the connection counts as fine.

const SLOW = new Set(["slow-2g", "2g", "3g"]);

export function musicAllowed({ connection, coarse }) {
  if (coarse) return false;
  if (connection?.saveData === true) return false;
  return !SLOW.has(connection?.effectiveType);
}

export const musicAllowedHere = () =>
  musicAllowed({
    connection: globalThis.navigator?.connection,
    coarse: globalThis.matchMedia?.("(pointer: coarse)").matches === true,
  });
