// Detects the device's keyboard layout as BAR's KeyboardLayout setting names it, for key labels.
// Bindings are scan codes, so the layout only changes labels. Chromium only, elsewhere qwerty.

const TELLTALES = [
  ["azerty", { KeyQ: "a", KeyW: "z" }],
  ["qwertz", { KeyY: "z", KeyZ: "y" }],
  ["dvorak", { KeyS: "o", KeyD: "e" }],
  ["colemak", { KeyS: "r", KeyE: "f" }],
];

// null for qwerty or a layout BAR does not list.
export function layoutOf(map) {
  const matches = ([, keys]) => Object.entries(keys).every(([code, key]) => map.get(code) === key);
  return TELLTALES.find(matches)?.[0] ?? null;
}

export async function detectLayout(nav = globalThis.navigator, ms = 500) {
  if (!nav?.keyboard?.getLayoutMap) return null;
  const timeout = new Promise((resolve) => setTimeout(resolve, ms, null));
  try {
    const map = await Promise.race([nav.keyboard.getLayoutMap(), timeout]);
    return map ? layoutOf(map) : null;
  } catch {
    return null;
  }
}
