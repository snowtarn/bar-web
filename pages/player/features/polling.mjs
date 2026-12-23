// Runs `poll` (async) now and every `ms`, but never while the last run is still waiting: an engine that
// loads answers nothing, and would answer every question asked meanwhile once it is done.
// Returns a function that stops it; a poll that answers false stops it too.
export function pollEvery(ms, poll) {
  let waiting = false;
  const run = async () => {
    if (waiting) return;
    waiting = true;
    try {
      if ((await poll()) === false) stop();
    } finally {
      waiting = false;
    }
  };
  const timer = setInterval(run, ms);
  const stop = () => clearInterval(timer);
  run();
  return stop;
}
