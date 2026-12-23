// Which renderer a page starts, and the WebGPU device if it is WebGPU: the
// choice (renderer-choice.ts: WebGPU when an adapter is offered, WebGL2
// otherwise, or the one a setting forces) made on what openGpu finds, so that
// the message says why WebGPU is not used.

import { type Choice, chooseRenderer, type Renderer } from "../../../scene/dist/index.js";
import { DevicePipelines } from "./device-pipelines.ts";
import {
  type GpuEnvironment,
  type GpuFailure,
  type OpenedGpu,
  openGpu,
  pageGpu,
} from "./open-device.ts";

export interface RendererStart {
  choice: Choice;
  /** The device, when WebGPU was chosen. */
  gpu: OpenedGpu | null;
  /** The device's pipelines: a page starts them, and its renderer takes them. */
  pipelines: DevicePipelines | null;
  /** Why WebGPU could not start (null when it did, or was not tried). */
  gpuFailure: GpuFailure | null;
}

/** Whether a canvas gives a WebGL2 context (the context is let go at once). */
function pageWebGl2(): boolean {
  const canvas =
    typeof document !== "undefined" ? document.createElement("canvas") : new OffscreenCanvas(1, 1);
  const gl = canvas.getContext("webgl2") as WebGL2RenderingContext | null;
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

export async function startRenderer(
  force: Renderer | null,
  env: GpuEnvironment = pageGpu(),
  webgl2: () => boolean = pageWebGl2,
): Promise<RendererStart> {
  let opened: OpenedGpu | GpuFailure | null = null;
  const choice = await chooseRenderer(
    {
      secureContext: env.secureContext,
      hasWebGpuApi: env.gpu !== undefined,
      requestAdapter: async () => {
        opened = await openGpu(env);
        if (opened.ok) return true;
        if (opened.reason === "no-adapter") return false;
        throw new Error(opened.detail);
      },
      webgl2,
    },
    force,
  );
  return settle(choice, opened, env);
}

// The device kept only if WebGPU is drawn with; why it is not, if it is not.
function settle(
  choice: Choice,
  opened: OpenedGpu | GpuFailure | null,
  env: GpuEnvironment,
): RendererStart {
  const result = opened ?? notTried(env);
  if (choice.renderer === "webgpu" && result?.ok)
    return { choice, gpu: result, pipelines: pipelinesFor(result, env), gpuFailure: null };
  if (result?.ok) result.device.destroy();
  return { choice, gpu: null, pipelines: null, gpuFailure: result && !result.ok ? result : null };
}

function pipelinesFor({ device }: OpenedGpu, { gpu }: GpuEnvironment): DevicePipelines {
  return new DevicePipelines(device, (gpu as GPU).getPreferredCanvasFormat());
}

// Why WebGPU was not asked for an adapter (no secure context, no navigator.gpu).
function notTried(env: GpuEnvironment): GpuFailure | null {
  if (!env.secureContext)
    return { ok: false, reason: "insecure-context", detail: "not a secure context" };
  if (!env.gpu) return { ok: false, reason: "no-webgpu", detail: "navigator.gpu is missing" };
  return null;
}
