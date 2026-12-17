// A room by link's tag in the usage statistics: the first 16 hex digits of a SHA-256 of its id,
// the same for everyone in the room and not the id itself (the room's link cannot be made from
// it), so that the sessions of one room can be told together.
//   await roomTag(id) -> "3fa2…" (16 hex)

const PREFIX = "bar-web room ";
const DIGITS = 16;

export async function roomTag(id, subtle = globalThis.crypto.subtle) {
  const bytes = new TextEncoder().encode(PREFIX + id);
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, DIGITS);
}
