// Waits on the page's clock: the next animation frame, some seconds, or a condition.

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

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
    await nextFrame();
  }
  return true;
}
