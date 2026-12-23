// Whether a page can draw at all, known before a long load: the renderer choice that
// startRendering makes (create-viewer.mjs) as soon as the page starts.

const never = new Promise(() => {});

// Stops the engine's worker of a page that cannot draw. The load screen goes too: the page's
// card says why, and nothing is loading behind it.
export const stopUndrawn = (worker, run) => () => {
  worker.terminate();
  run.loadStop();
  run.loadScreen?.remove();
  run.loadScreen = null;
};

// When `started` (startRendering's promise) found neither WebGPU nor WebGL2, the engine has
// nothing to run for: calls stopEngine() and resolves to the reason in words. Never resolves
// otherwise, nor when the start fails (createViewer tells that).
export function rendererMissing(started, stopEngine) {
  return started.then(
    ({ choice }) => {
      if (choice.renderer !== null) return never;
      stopEngine();
      return choice.message;
    },
    () => never,
  );
}
