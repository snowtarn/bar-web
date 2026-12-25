// What could not be read is asked for again when the browser is online again, and now and then while
// the page is seen: a server that was out of reach for a while comes back without an event.
// `holders` keep what they lack: the viewer (renderer/ts/scene asset-loading.ts retryLost) and the
// finer models (finer-models.mjs).

const EVERY_MS = 30_000;

export function readLostAgain(holders, browser = globalThis) {
  const { document } = browser;
  const retry = () => {
    for (const holder of holders) holder.retryLost();
  };
  browser.addEventListener("online", retry);
  browser.setInterval(() => {
    if (document.visibilityState !== "hidden") retry();
  }, EVERY_MS);
}
