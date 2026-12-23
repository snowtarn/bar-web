// When the browser's storage has no room for a game: the browser's own error, and ours that the
// page turns into a card (storage-room.mjs makes the room, viewer/engine-problems.mjs tells).

export function isStorageFull(error) {
  for (let e = error; e; e = e.cause) if (e.name === "QuotaExceededError") return true;
  return false;
}

export class StorageShort extends Error {
  constructor(neededBytes) {
    super(`${Math.round(neededBytes)} bytes needed`);
    this.name = "StorageShort";
  }
}

// The bytes needed (0: not known), from the text a StorageShort became on its way to the page (error-text.mjs),
// or null for any other error.
export function shortageIn(text) {
  const found = /StorageShort: (\d+) bytes needed/.exec(`${text ?? ""}`);
  return found ? Number(found[1]) : null;
}
