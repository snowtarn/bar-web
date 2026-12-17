// The feedback contract's limits and field rules: the form and the dev server's endpoint
// (src/feedback.ts) use them, the hosted function must enforce them too.

export const FORMAT = "bar-feedback";
export const VERSION = 1;
// The kinds the site's endpoint accepts that the form offers: "request" is the form's Feature.
export const KINDS = ["request", "bug"];

// Lengths are in characters (Unicode code points); the body is also capped in bytes.
export const LIMITS = {
  bodyBytes: 64 * 1024,
  text: 5000,
  contact: 200,
  attachments: { device: 12000, position: 2000, debug: 12000 },
};

export const ATTACHMENT_KEYS = Object.keys(LIMITS.attachments);

// Tab, line feed and carriage return are allowed in a text; no other control character.
function hasControl(text) {
  for (const char of text) {
    const code = char.codePointAt(0);
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
    if (control && ![0x09, 0x0a, 0x0d].includes(code)) return true;
  }
  return false;
}

export function lengthOf(text) {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export function validString(value, max, min = 0) {
  if (typeof value !== "string" || !value.isWellFormed() || hasControl(value)) return false;
  const n = lengthOf(value);
  return n >= min && n <= max;
}
