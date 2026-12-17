// Asks the fallback's helper (fallback-worker.mjs) for its summary once the engine exits.
// The helper is not terminated: it still answers the page's reads of game files
// (game-files.mjs) that may be in flight when the replay ends.

// Resolves null when the helper has not answered within `waitMs`.
export async function helperSummary(helper, summary, waitMs) {
  helper.postMessage({ stop: true });
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  try {
    return await Promise.race([summary, late]);
  } finally {
    clearTimeout(timer);
  }
}
