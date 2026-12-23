// The games played in this browser, kept in IndexedDB (game-log.mjs has their shape). They stay
// here: nothing sends them. A browser that refuses the database keeps no games.

const DATABASE = "bar-games";
const GAMES = "games"; // by id
const BY_START = "started"; // the index the oldest are dropped by
export const KEEP = 1000;

function answered(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function openDatabase(name) {
  const request = globalThis.indexedDB.open(name, 1);
  request.onupgradeneeded = () =>
    request.result
      .createObjectStore(GAMES, { keyPath: "id" })
      .createIndex(BY_START, BY_START, { unique: false });
  return answered(request);
}

// Committed at once, since the page may be on its way out.
function write(db, game) {
  const change = db.transaction(GAMES, "readwrite");
  change.objectStore(GAMES).put(game);
  change.commit();
}

async function dropOldest(db, keep) {
  const games = db.transaction(GAMES, "readwrite").objectStore(GAMES);
  const extra = (await answered(games.count())) - keep;
  if (extra <= 0) return;
  const oldest = await answered(games.index(BY_START).getAllKeys(null, extra));
  for (const id of oldest) games.delete(id);
}

// A write resolves false, and a read finds nothing, where the browser refuses.
export function gameStore({ name = DATABASE, keep = KEEP } = {}) {
  let db = null; // once open, a put reaches the database before it returns
  const opened = openDatabase(name).then((database) => {
    db = database;
    return database;
  });
  opened.catch(() => {});
  const read = async (ask, otherwise) => {
    try {
      const games = (await opened).transaction(GAMES).objectStore(GAMES);
      return (await answered(ask(games))) ?? otherwise;
    } catch {
      return otherwise;
    }
  };
  return {
    async put(game) {
      try {
        write(db ?? (await opened), game);
        return true;
      } catch {
        return false;
      }
    },
    trim: () => opened.then((database) => dropOldest(database, keep)).catch(() => {}),
    get: (id) => read((games) => games.get(id), null),
    // Oldest first.
    all: () => read((games) => games.index(BY_START).getAll(), []),
  };
}
