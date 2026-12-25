// The viewer asks again for the unit models and textures that could not be read (renderer/ts/scene
// model-loader.ts retryLost) when the browser is online again, and now and then while the page is
// seen: a server that was out of reach for a while comes back without an event.

const EVERY_MS = 30_000;

export function readLostAgain(viewer, browser = globalThis) {
  const { document } = browser;
  browser.addEventListener("online", () => viewer.retryLost());
  browser.setInterval(() => {
    if (document.visibilityState !== "hidden") viewer.retryLost();
  }, EVERY_MS);
}
