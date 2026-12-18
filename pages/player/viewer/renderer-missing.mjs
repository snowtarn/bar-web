// Whether a page can draw at all, known before a long load: the renderer choice that
// startRenderer makes (create-viewer.mjs) as soon as the page starts.

const never = new Promise(() => {});

// Resolves to the reason in words when `started` (startRenderer's promise) found neither WebGPU
// nor WebGL2; never resolves otherwise, nor when the start fails (createViewer tells that).
export function rendererMissing(started) {
  return started.then(
    ({ choice }) => (choice.renderer === null ? choice.message : never),
    () => never,
  );
}
