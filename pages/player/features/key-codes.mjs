// DOM keys as SDL key and scan codes, as the engine's key bindings name them. A DOM `code` maps to
// the scan code; the key code is the unshifted character, or the scan code with SDL's mark.

const SCANCODE_MASK = 1 << 30; // SDLK_SCANCODE_MASK

const letters = Object.fromEntries(
  [..."abcdefghijklmnopqrstuvwxyz"].map((c, i) => [`Key${c.toUpperCase()}`, 4 + i]),
);
const digits = Object.fromEntries([..."1234567890"].map((c, i) => [`Digit${c}`, 30 + i]));
const functionKeys = Object.fromEntries([
  ...Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 58 + i]),
  ...Array.from({ length: 12 }, (_, i) => [`F${i + 13}`, 104 + i]),
]);
const numpad = Object.fromEntries([
  ...Array.from({ length: 9 }, (_, i) => [`Numpad${i + 1}`, 89 + i]),
  ["Numpad0", 98],
]);

// DOM `code` -> SDL scan code (SDL_scancode.h).
const SCAN_CODES = {
  ...letters,
  ...digits,
  ...functionKeys,
  ...numpad,
  Enter: 40,
  Escape: 41,
  Backspace: 42,
  Tab: 43,
  Space: 44,
  Minus: 45,
  Equal: 46,
  BracketLeft: 47,
  BracketRight: 48,
  Backslash: 49,
  Semicolon: 51,
  Quote: 52,
  Backquote: 53,
  Comma: 54,
  Period: 55,
  Slash: 56,
  CapsLock: 57,
  PrintScreen: 70,
  ScrollLock: 71,
  Pause: 72,
  Insert: 73,
  Home: 74,
  PageUp: 75,
  Delete: 76,
  End: 77,
  PageDown: 78,
  ArrowRight: 79,
  ArrowLeft: 80,
  ArrowDown: 81,
  ArrowUp: 82,
  NumLock: 83,
  NumpadDivide: 84,
  NumpadMultiply: 85,
  NumpadSubtract: 86,
  NumpadAdd: 87,
  NumpadEnter: 88,
  NumpadDecimal: 99,
  IntlBackslash: 100,
  ContextMenu: 101,
  ControlLeft: 224,
  ShiftLeft: 225,
  AltLeft: 226,
  MetaLeft: 227,
  ControlRight: 228,
  ShiftRight: 229,
  AltRight: 230,
  MetaRight: 231,
};

// For shifted or composed keys, where the page cannot see the layout's character.
const US_CHARACTERS = {
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlBackslash: "\\",
};

// Keys whose SDL key code is a control character rather than their scan code with the mark.
const CONTROL_CHARACTERS = { Enter: 13, Escape: 27, Backspace: 8, Tab: 9, Space: 32, Delete: 127 };

function unshifted(e) {
  if (e.code.startsWith("Key") || e.code.startsWith("Digit")) {
    const own = e.key?.length === 1 ? e.key.toLowerCase() : "";
    if (/^[a-z]$/.test(own) && e.code.startsWith("Key")) return own;
    return e.code.slice(e.code.startsWith("Key") ? 3 : 5).toLowerCase();
  }
  if (!(e.code in US_CHARACTERS)) return "";
  const own = e.key?.length === 1 && !e.shiftKey ? e.key : "";
  return own || US_CHARACTERS[e.code];
}

export const scanCodeOf = (e) => SCAN_CODES[e.code] ?? 0;

export function keyCodeOf(e) {
  if (e.code in CONTROL_CHARACTERS) return CONTROL_CHARACTERS[e.code];
  const character = unshifted(e);
  if (character) return character.codePointAt(0);
  const scan = scanCodeOf(e);
  return scan === 0 ? 0 : scan | SCANCODE_MASK;
}
