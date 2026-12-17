// The visitor id: a random anonymous id kept while usage statistics are on, so that a return
// visit can be told from a new one (docs/telemetry.md). Where storage is refused there is none.

import { sessionId } from "./config.mjs";

export const VISITOR_KEY = "bar-web.usage.visitor";

const VALID = /^[0-9a-f]{16}$/;

// `storage()`: localStorage (may throw) or null.
export function visitorId(storage, crypto = globalThis.crypto) {
  try {
    const store = storage();
    if (!store) return null;
    const kept = store.getItem(VISITOR_KEY);
    if (VALID.test(kept)) return kept;
    const made = sessionId(crypto);
    store.setItem(VISITOR_KEY, made);
    return made;
  } catch {
    return null;
  }
}

export function forgetVisitor(storage) {
  try {
    storage()?.removeItem(VISITOR_KEY);
  } catch {
    // storage refused: nothing stored either
  }
}
