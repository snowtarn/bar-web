// The viewer (renderer v0) on the backend the browser offers: WebGPU, else WebGL2.

import { Viewer, waveTexture } from "../../../renderer/ts/scene/dist/index.js";
import { startRenderer, webGpuBackend } from "../../../renderer/ts/webgpu/dist/index.js";
import { usageHandle } from "../../usage/index.mjs";
import { loadPart } from "../ui/load-part.mjs";
import { PageProblem } from "../ui/page-problem.mjs";
import { gameWebGl2 } from "./webgl2-context.mjs";

// The renderer's start (its choice, WebGPU device and pipelines, or the canvas's WebGL2 context
// and programs) for a page to begin early and hand to createViewer as options.started, with the
// same canvas. samples: as createViewer will be given them. models: what draws the models is made
// too, for a page whose first picture is far off (else once they are loaded: it would hold it up).
// firstPicture: resolves once the page has drawn it, for one whose first picture waits for the
// pipelines: those it can do without are made after it.
export async function startRendering(
  canvas,
  renderer,
  { samples, models = false, firstPicture } = {},
) {
  const start = await startRenderer(renderer ?? null);
  start.pipelines?.start(samples, models ? ["models"] : [], firstPicture);
  waveTexture(); // kept for the renderer, which would hold up a frame with it
  if (start.choice.renderer !== "webgl2") return start;
  canvas.style.visibility = "hidden"; // black once it has its context: what is behind it stays seen
  // One that failed is tried again by createViewer, which tells of it.
  return { ...start, webgl2: startWebGl2(canvas).catch(() => null) };
}

// The canvas's context and its programs in the making, with the backend (loaded only when chosen).
async function startWebGl2(canvas) {
  const backend = await loadPart(() => import("../../../renderer/ts/webgl2/dist/index.js"));
  return { backend, programs: new backend.GlPrograms(gameWebGl2(canvas)) };
}

// Renderer v0 drawing from `reader` into `canvas` on options.renderer ("webgpu", "webgl2"; null:
// WebGPU when it gives an adapter, else WebGL2; renderer-start.ts). Throws with the reason in
// words (error.choice.message) when neither can start. options.started: startRendering's promise
// when the page asked for the device early. A lost device goes to options.onLost.
export async function createViewer(canvas, reader, options = {}) {
  const start = await (options.started ?? startRenderer(options.renderer ?? null));
  const { choice } = start;
  if (choice.renderer === null) throw Object.assign(new Error(choice.message), { choice });
  const created =
    choice.renderer === "webgl2"
      ? await webGl2Viewer(canvas, reader, start, options)
      : webGpuViewer(canvas, reader, start.gpu, await drawingParts(start, options));
  created.viewer.onLost = (lost) => options.onLost?.(lost);
  usageHandle()?.attachViewer(created.viewer, { choice }); // its render scale, speeds, lost device
  created.viewer.start();
  return { ...created, choice, gpuFailure: start.gpuFailure };
}

// The device's pipelines for the first picture, and its errors from now on: one that failed tells
// of it as it is taken.
async function drawingParts({ gpu, pipelines }, { samples }) {
  const gpuErrors = [];
  gpu.device.addEventListener("uncapturederror", (event) => {
    if (gpuErrors.length < 10) gpuErrors.push(event.error.message);
  });
  return { gpuErrors, pipelines: await pipelines.take(samples) };
}

// Nothing is awaited from here until the viewer draws, so that a device lost by now stops it.
function webGpuViewer(canvas, reader, { adapter, device, features }, { gpuErrors, pipelines }) {
  const viewer = new Viewer(canvas, reader, webGpuBackend(device, canvas, pipelines));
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

// options.skip: webgl2 pass names to leave out, comma-separated (passes/pass-list.ts).
async function webGl2Viewer(canvas, reader, start, options) {
  const { backend, programs } = (await start.webgl2) ?? (await startWebGl2(canvas));
  const { gl } = programs;
  const made = await programs.take().catch((cause) => {
    throw gl.isContextLost() ? new PageProblem("gpuLost", { cause }) : cause;
  });
  const glOptions = { samples: options.samples, skip: backend.passSet(options.skip ?? null) };
  const viewer = new Viewer(
    canvas,
    reader,
    (frame) => new backend.GlBackend(gl, canvas, frame, made, glOptions),
  );
  canvas.style.visibility = "";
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
