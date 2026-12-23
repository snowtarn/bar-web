// How a network game ends without the engine saying so: it would only stop getting frames.

const EVERY_MS = 1000;
const QUIET_MS = 5000;

// A friend's game in a room by link ends with the host's, told by the room's running flag.
// Resolves once the room's game has run and then stopped.
export function hostEnded(read, { every = setInterval, stop = clearInterval } = {}) {
  return new Promise((resolve) => {
    let seen = false;
    const timer = every(() => {
      const running = read()?.running;
      if (running) seen = true;
      else if (seen && running === false) {
        stop(timer);
        resolve();
      }
    }, EVERY_MS);
  });
}

// To call once the game's socket has closed: resolves when the engine has played what it still
// held, seen by its pictures (`published`, their count) standing still.
export function playedOut(published, { every = setInterval, stop = clearInterval } = {}) {
  return new Promise((resolve) => {
    let last = published();
    let quietMs = 0;
    const timer = every(() => {
      const count = published();
      quietMs = count === last ? quietMs + EVERY_MS : 0;
      last = count;
      if (quietMs < QUIET_MS) return;
      stop(timer);
      resolve();
    }, EVERY_MS);
  });
}
