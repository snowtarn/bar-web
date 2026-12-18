// The viewer (renderer v0) on the backend the browser offers: WebGPU, else WebGL2.

import { Viewer } from "../../../renderer/ts/scene/dist/index.js";
import { startRenderer, webGpuBackend } from "../../../renderer/ts/webgpu/dist/index.js";
import { usageHandle } from "../../usage/index.mjs";
import { loadPart } from "../ui/load-part.mjs";

// The renderer's start (its choice and WebGPU device) for a page to begin early and hand to
// createViewer as options.started.
export const startRendering = (renderer) => startRenderer(renderer ?? null);

// Renderer v0 drawing from `reader` into `canvas` on options.renderer ("webgpu", "webgl2"; null:
// WebGPU when it gives an adapter, else WebGL2; renderer-start.ts). Throws with the reason in
// words (error.choice.message) when neither can start. options.started: startRenderer's promise
// when the page asked for the device early. A lost device goes to options.onLost.
export async function createViewer(canvas, reader, options = {}) {
  const start = await (options.started ?? startRenderer(options.renderer ?? null));
  const { choice } = start;
  if (choice.renderer === null) throw Object.assign(new Error(choice.message), { choice });
  const created =
    choice.renderer === "webgl2"
      ? await webGl2Viewer(canvas, reader, options)
      : webGpuViewer(canvas, reader, start.gpu, options);
  created.viewer.onLost = (lost) => options.onLost?.(lost);
  usageHandle()?.attachViewer(created.viewer, { choice }); // its render scale, speeds, lost device
  created.viewer.start();
  return { ...created, choice, gpuFailure: start.gpuFailure };
}

function webGpuViewer(canvas, reader, { adapter, device, features }, options) {
  const gpuErrors = [];
  device.addEventListener("uncapturederror", (event) => {
    if (gpuErrors.length < 10) gpuErrors.push(event.error.message);
  });
  const viewer = new Viewer(canvas, reader, webGpuBackend(device, canvas, options));
  return {
    viewer,
    gpuErrors,
    adapter: `${adapter.info.vendor} ${adapter.info.architecture}`.trim(),
    gpu: {
      webgpu: adapterInfo(adapter),
      webgl: webglRenderer(),
      features,
      limits: gpuLimits(device),
    },
  };
}

function gpuLimits({ limits }) {
  return [
    ["Max texture size", limits.maxTextureDimension2D],
    ["Max buffer", limits.maxBufferSize, "bytes"],
    ["Max storage binding", limits.maxStorageBufferBindingSize, "bytes"],
  ];
}

function glLimits(gl) {
  return [
    ["Max texture size", gl.getParameter(gl.MAX_TEXTURE_SIZE)],
    ["Max renderbuffer", gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)],
    ["Max samples", gl.getParameter(gl.MAX_SAMPLES)],
  ];
}

// The WebGL2 backend (loaded only when chosen); options.skip: webgl2 pass names to leave
// out, comma-separated (passes/pass-list.ts).
async function webGl2Viewer(canvas, reader, options) {
  const { GlBackend, passSet } = await loadPart(
    () => import("../../../renderer/ts/webgl2/dist/index.js"),
  );
  const gl = canvas.getContext("webgl2", { antialias: false, depth: true, alpha: false });
  const glOptions = { samples: options.samples, skip: passSet(options.skip ?? null) };
  const viewer = new Viewer(canvas, reader, (frame) => new GlBackend(gl, canvas, frame, glOptions));
  const webgl = webglRenderer();
  return {
    viewer,
    gpuErrors: [],
    adapter: `webgl2 ${webgl?.renderer ?? ""}`.trim(),
    gpu: { webgpu: null, webgl, features: [], limits: glLimits(gl) },
  };
}

function adapterInfo(adapter) {
  const { vendor, architecture, device, description } = adapter.info;
  const isFallbackAdapter = adapter.info.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null;
  return { vendor, architecture, device, description, isFallbackAdapter };
}

// The unmasked WebGL renderer and vendor of a throwaway context: tells whether the browser
// draws on the GPU (e.g. ANGLE on Metal) or in software.
function webglRenderer() {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
  if (!gl) return null;
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const info = debug
    ? {
        renderer: gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        vendor: gl.getParameter(debug.UNMASKED_VENDOR_WEBGL),
      }
    : { renderer: null, vendor: null };
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return info;
}
