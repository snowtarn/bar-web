// Fetches a chosen replay's files ahead into the HTTP cache, where the watch page finds them.
// One replay at a time: a newer choice aborts the older one's fetches so it gets the whole link.
// Low priority and a few at a time, so the list never waits for it.

export const AT_ONCE = 2;

export function upTo(files, cap) {
  let total = 0;
  return files.filter((f) => {
    total += f.bytes ?? 0;
    return total <= cap;
  });
}

export function createAhead({ fetchFn = fetch, atOnce = AT_ONCE } = {}) {
  const done = new Set(); // URLs fetched, or under way
  const running = new Map(); // URL -> its AbortController
  let queue = [];
  const stats = { files: 0, bytes: 0, failed: 0, stopped: 0 };
  const idle = [];

  const settle = () => {
    if (running.size === 0 && queue.length === 0) for (const resolve of idle.splice(0)) resolve();
  };
  const fetchOne = ({ url, bytes }) => {
    const stop = new AbortController();
    running.set(url, stop);
    fetchFn(url, { priority: "low", signal: stop.signal })
      .then((response) => (response.ok ? response.blob() : Promise.reject(response.status)))
      .then(() => {
        stats.files++;
        stats.bytes += bytes ?? 0;
      })
      .catch(() => {
        if (stop.signal.aborted) stats.stopped++;
        else stats.failed++;
        done.delete(url);
      })
      .finally(() => {
        running.delete(url);
        pump();
        settle();
      });
  };
  const pump = () => {
    while (running.size < atOnce && queue.length > 0) fetchOne(queue.shift());
  };

  return {
    stats,
    want(files) {
      const wanted = new Set(files.map((f) => f.url));
      for (const f of queue) done.delete(f.url); // dropped before they were asked for
      for (const [url, stop] of running) if (!wanted.has(url)) stop.abort();
      queue = [];
      for (const f of files) {
        if (done.has(f.url)) continue; // fetched, under way, or named twice (shared textures)
        done.add(f.url);
        queue.push(f);
      }
      pump();
      settle();
    },
    has: (url) => done.has(url),
    idle: () =>
      new Promise((resolve) => {
        idle.push(resolve);
        settle();
      }),
  };
}
