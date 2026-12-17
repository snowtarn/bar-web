// The one rule for an address a page did not write itself, before it is fetched, imported,
// gone to or linked (docs/interface-guide.md, "Which addresses a page takes"). Allowed origins
// are the page's own and those site.json names. A parameter never adds one.

import { namedOrigins } from "./site-config.mjs";

export const MAX_ADDRESS_LENGTH = 2048;

// What a use expects of an address's path.
const SHAPES = {
  any: () => true,
  directory: (path) => path.endsWith("/"),
  json: (path) => path.endsWith(".json"),
  script: (path) => /\.m?js$/.test(path),
};

export class AddressRefused extends Error {
  // what: the parameter or field ("rec=", "engine"), reason: why, in a few words
  constructor(what, reason) {
    super(`${what} refused: ${reason}`);
    this.name = "AddressRefused";
    this.what = what;
    this.reason = reason;
  }
}

// Control characters, whitespace (the parser drops or keeps them silently) and
// backslashes (the parser reads them as slashes).
const BACKSLASH = 0x5c;
const ALSO_UNSAFE = new Set([0x2028, 0x2029, 0xfeff, BACKSLASH]);
const unsafe = (code) => code <= 0x20 || (code >= 0x7f && code <= 0xa0) || ALSO_UNSAFE.has(code);
const hasUnsafe = (value) => [...value].some((char) => unsafe(char.codePointAt(0)));
const SCHEMES = new Set(["http:", "https:"]);

export function allowedOrigins(here, site = {}) {
  return [...new Set([new URL(here).origin, ...namedOrigins(site)])];
}

// The page's own origin alone: for scripts and the site's own pages.
export function ownOrigin(here) {
  return [new URL(here).origin];
}

function parsed(value, base, what) {
  if (typeof value !== "string" || value === "") throw new AddressRefused(what, "no address");
  if (value.length > MAX_ADDRESS_LENGTH) throw new AddressRefused(what, "too long");
  if (hasUnsafe(value)) throw new AddressRefused(what, "a character not allowed in an address");
  try {
    return new URL(value, base);
  } catch {
    throw new AddressRefused(what, "not an address");
  }
}

// Throws an AddressRefused. `shape` is a key of SHAPES, `what` names the address in the reason.
export function allowedAddress(value, base, { origins, shape = "any", what = "address" }) {
  const url = parsed(value, base, what);
  if (!SCHEMES.has(url.protocol)) throw new AddressRefused(what, `the scheme ${url.protocol}`);
  if (url.username || url.password) throw new AddressRefused(what, "a user name or password");
  if (!origins.includes(url.origin)) throw new AddressRefused(what, `the origin ${url.origin}`);
  if (!SHAPES[shape](url.pathname)) throw new AddressRefused(what, `not a ${shape} address`);
  return url.href;
}

export function allowedOrNull(value, base, rule) {
  try {
    return allowedAddress(value, base, rule);
  } catch (error) {
    if (error instanceof AddressRefused) return null;
    throw error;
  }
}
