// One tab of this browser works at a time: the one that holds the lock. The page itself holds it,
// not a worker, as Chrome does not freeze a page that holds a lock.

const LOCK = "bar-web.contribute";

// Answers how to let go of it, or null where another tab has it.
export function becomeTheOne(locks = navigator.locks) {
  return new Promise((resolve, reject) => {
    const held = (lock) => {
      if (!lock) return resolve(null);
      return new Promise((release) => resolve(release));
    };
    locks.request(LOCK, { ifAvailable: true }, held).catch(reject);
  });
}
