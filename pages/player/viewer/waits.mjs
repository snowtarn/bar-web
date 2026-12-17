// Waits on the page's clock: the next animation frame, some seconds, or a condition.

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

export async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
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
