// Keeps the screen on while the page is in sight and at work, by the wake lock the browser offers.
// It is gone whenever the page is hidden, so it is asked for again when it is back.

export function keepAwake({ doc = document, wakeLock = navigator.wakeLock } = {}) {
  let sentinel = null;
  let ended = false;
  const release = () => sentinel?.release().catch(() => {});
  const ask = async () => {
    if (doc.visibilityState !== "visible" || ended) return;
    sentinel = (await wakeLock?.request("screen").catch(() => null)) ?? null; // refused on low battery
    if (ended) release();
  };
  doc.addEventListener("visibilitychange", ask);
  ask();
  return () => {
    ended = true;
    doc.removeEventListener("visibilitychange", ask);
    release();
  };
}
