// A download's numbers (opfs-cache.mjs stats) as messages for the loading screen, at most one in
// EVERY_MS, but for the first of a batch and its last.

const EVERY_MS = 1000;

export function progressReports(post, { now = () => performance.now(), ...fields } = {}) {
  let reported = 0;
  let batch = null;
  return (stats) => {
    if (stats.batch === batch && now() - reported < EVERY_MS && !stats.finished) return;
    batch = stats.batch;
    reported = now();
    post({ progress: { phase: "download", ...stats, ...fields } });
  };
}
