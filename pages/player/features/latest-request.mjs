// Requests that follow the pointer: one at a time, keeping only the latest wish while one waits.
// A repeated wish is asked again after `refreshMs`: its answer may change unseen (the build facing).

export function createLatestRequest({
  request,
  onAnswer,
  refreshMs = 150,
  now = () => performance.now(),
}) {
  let waiting = false;
  let wanted = null;
  let last = null;
  const stats = { asked: 0, answered: 0, failed: 0, waitMs: 0, maxWaitMs: 0 };

  const isLast = (wish) =>
    last !== null && last.text === wish.text && last.options === wish.options;

  function send(wish) {
    waiting = true;
    last = { ...wish, at: now() };
    stats.asked++;
    request(wish.text, wish.options)
      .then((text) => {
        const waited = now() - last.at;
        stats.answered++;
        stats.waitMs += waited;
        stats.maxWaitMs = Math.max(stats.maxWaitMs, waited);
        onAnswer(text, wish);
      })
      .catch(() => stats.failed++)
      .finally(() => {
        waiting = false;
        const next = wanted;
        wanted = null;
        if (next && !isLast(next)) send(next);
      });
  }

  return {
    ask(text, options = 0) {
      const wish = { text, options };
      if (waiting) wanted = wish;
      else if (!isLast(wish) || now() - last.at >= refreshMs) send(wish);
    },
    stats: () => ({ ...stats }),
  };
}
