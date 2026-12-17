// A friend's game in a room by link ends with the host's. The friend's engine would only stop
// getting frames, so the room's running flag tells.

const EVERY_MS = 1000;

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
