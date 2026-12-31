// Waits on the page's clock: the next animation frame, some seconds, or a condition.

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const LOOK_MS = 500;

// When to look at a condition again: at the next animation frame, or after LOOK_MS without one. A
// hidden tab has none in Chrome, and in Firefox one after 1, 2, 4, 8 and so on seconds.
export function nextLook(env = globalThis) {
  return new Promise((resolve) => {
    const look = () => {
      env.cancelAnimationFrame(frame);
      env.clearTimeout(timer);
      resolve();
    };
    const frame = env.requestAnimationFrame(look);
    const timer = env.setTimeout(look, LOOK_MS);
  });
}

export async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
}

// A tab in the background starts nothing.
export function untilShown(doc = document) {
  return new Promise((resolve) => {
    const check = () => {
      if (doc.visibilityState === "hidden") return;
      doc.removeEventListener("visibilitychange", check);
      resolve();
    };
    doc.addEventListener("visibilitychange", check);
    check();
  });
}

export function seconds(s) {
  return new Promise((resolve) => setTimeout(resolve, s * 1000));
}

export async function until(condition, timeoutMs = Number.POSITIVE_INFINITY) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return false;
    await nextLook();
  }
  return true;
}
