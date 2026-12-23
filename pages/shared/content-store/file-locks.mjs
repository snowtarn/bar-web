// Web Locks for the cache (player/replay/opfs-cache.mjs): an exclusive lock per file while it is
// written, a shared one per context while it lives (so others can tell its temporary files are
// left over), and a shared one while anything is written (so clearing the cache can tell). A
// lock is released when its holder ends, a killed tab included.
//
// Without navigator.locks (not a secure context) a lock manager of this context's own stands
// in: files of one tab stay apart and the cache stays uncorrupted (files are published by
// renaming), but two tabs may download the same file. It also stands in for files held in memory,
// which no other context shares.

import { heldInMemory } from "./storage-root.mjs";

export const BUSY = Symbol("busy");

export function createLockManager() {
  const held = new Map(); // name -> {shared: number, exclusive: boolean}
  const waiting = new Map(); // name -> [() => void]
  const state = (name) => {
    if (!held.has(name)) held.set(name, { shared: 0, exclusive: false });
    return held.get(name);
  };
  const free = (name, mode) => {
    const s = state(name);
    return mode === "shared" ? !s.exclusive : !s.exclusive && s.shared === 0;
  };
  const take = (name, mode) => {
    const s = state(name);
    if (mode === "shared") s.shared++;
    else s.exclusive = true;
  };
  const release = (name, mode) => {
    const s = state(name);
    if (mode === "shared") s.shared--;
    else s.exclusive = false;
    for (const wake of waiting.get(name)?.splice(0) ?? []) wake();
  };
  return {
    async request(name, { mode = "exclusive", ifAvailable = false } = {}, callback) {
      while (!free(name, mode)) {
        if (ifAvailable) return callback(null);
        await new Promise((wake) => waiting.set(name, [...(waiting.get(name) ?? []), wake]));
      }
      take(name, mode);
      try {
        return await callback({ name, mode });
      } finally {
        release(name, mode);
      }
    },
  };
}

const own = createLockManager();
const shared = () => (heldInMemory() ? undefined : globalThis.navigator?.locks);
const manager = () => shared() ?? own;

// Runs fn holding the lock `name`. With ifAvailable, fn is skipped when another holds it,
// and the result is BUSY.
export async function withLock(name, fn, { mode = "exclusive", ifAvailable = false } = {}) {
  return manager().request(name, { mode, ifAvailable }, (lock) => (lock ? fn() : BUSY));
}

// The names of the locks held by every tab, or null where only this context's are known.
export async function heldLocks() {
  const locks = shared();
  return locks ? (await locks.query()).held.map(({ name }) => name) : null;
}

export function holdWhileAlive(name) {
  return new Promise((held) => {
    manager().request(name, { mode: "shared" }, () => {
      held();
      return new Promise(() => {});
    });
  });
}
