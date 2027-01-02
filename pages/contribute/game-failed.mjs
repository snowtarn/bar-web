// Why a game was not recorded, by `reason` as the site's API takes it: desync, memory, download,
// engine, encode, storage, upload or other.

export class GameFailed extends Error {
  constructor(reason, message = reason) {
    super(message);
    this.name = "GameFailed";
    this.reason = reason;
  }
}

const OUT_OF_MEMORY =
  /out of memory|memory access out of bounds|could not allocate|Array buffer allocation/i;
const NO_ROOM = /QuotaExceeded/i;

// The reason of a failed run of the simulation worker: its message {error, step, reason}, `reason`
// as load-error.mjs has them.
export function failureOf({ error = "", reason }) {
  if (NO_ROOM.test(error) || reason === "storage") return new GameFailed("storage", error);
  if (OUT_OF_MEMORY.test(error)) return new GameFailed("memory", error);
  return new GameFailed(reason ? "download" : "engine", error);
}
