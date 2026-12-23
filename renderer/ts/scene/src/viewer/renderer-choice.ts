// Which renderer a page starts: WebGPU when the browser offers
// an adapter, WebGL2 otherwise, or the one a setting forces; and, when it can
// start neither, why, in words a viewer understands. The reasons are told
// apart because their fixes differ: a page served without HTTPS is ours to fix,
// a browser without WebGPU or without an adapter for this device is not.

import type { Lost } from "../frame/backend.ts";

export type Renderer = "webgpu" | "webgl2";

/** Why WebGPU is not used, or "ok". */
export type WebGpuStatus =
  | "ok"
  | "insecure-context"
  | "no-webgpu"
  | "no-adapter"
  | "adapter-failed";

/** What the page can find out about the browser (navigator.gpu, a webgl2 context). */
export interface Probes {
  secureContext: boolean;
  hasWebGpuApi: boolean;
  /** True if an adapter is offered; throws if asking fails. */
  requestAdapter(): Promise<boolean>;
  /** Whether a canvas gives a webgl2 context. */
  webgl2(): boolean;
}

export interface Choice {
  renderer: Renderer | null;
  webgpu: WebGpuStatus;
  webgl2: boolean;
  /** For the viewer: why this renderer, or why none (null when WebGPU simply works). */
  message: string | null;
}

const WHY_NOT_WEBGPU: Record<Exclude<WebGpuStatus, "ok">, string> = {
  "insecure-context":
    "This page was not opened over HTTPS, and browsers give WebGPU only to secure pages.",
  "no-webgpu":
    "This browser does not have WebGPU, which a recent Chrome, Edge, Firefox or Safari does.",
  "no-adapter":
    "This browser has WebGPU but offers it no graphics adapter on this device (it may be turned off for this GPU or need a browser setting).",
  "adapter-failed": "This browser's WebGPU failed to start.",
};

const NO_WEBGL2 =
  "It does not offer WebGL2 either (it may be turned off in the settings or for this GPU), so this page cannot draw the game here. Use a recent Chrome, Edge, Firefox or Safari, with hardware acceleration on.";

export async function webGpuStatus(probes: Probes): Promise<WebGpuStatus> {
  if (!probes.secureContext) return "insecure-context";
  if (!probes.hasWebGpuApi) return "no-webgpu";
  try {
    return (await probes.requestAdapter()) ? "ok" : "no-adapter";
  } catch {
    return "adapter-failed";
  }
}

/** The renderer to start; `force` is the viewer's setting (null: choose). */
export async function chooseRenderer(probes: Probes, force: Renderer | null): Promise<Choice> {
  const webgpu = await webGpuStatus(probes);
  const webgl2 = probes.webgl2();
  if (force === "webgpu") return forcedWebGpu(webgpu, webgl2);
  if (force === "webgl2") return forcedWebGl2(webgpu, webgl2);
  if (webgpu === "ok") return { renderer: "webgpu", webgpu, webgl2, message: null };
  const why = WHY_NOT_WEBGPU[webgpu];
  if (webgl2)
    return { renderer: "webgl2", webgpu, webgl2, message: `${why} Drawing with WebGL2 instead.` };
  return { renderer: null, webgpu, webgl2, message: `${why} ${NO_WEBGL2}` };
}

function forcedWebGpu(webgpu: WebGpuStatus, webgl2: boolean): Choice {
  if (webgpu === "ok") return { renderer: "webgpu", webgpu, webgl2, message: null };
  const why = WHY_NOT_WEBGPU[webgpu];
  return {
    renderer: null,
    webgpu,
    webgl2,
    message: `${why} The WebGPU renderer was asked for. Choose automatic or WebGL2 in the settings.`,
  };
}

function forcedWebGl2(webgpu: WebGpuStatus, webgl2: boolean): Choice {
  if (webgl2)
    return { renderer: "webgl2", webgpu, webgl2, message: "Drawing with WebGL2, as asked." };
  return {
    renderer: null,
    webgpu,
    webgl2,
    message:
      "This browser does not offer WebGL2. The WebGL2 renderer was asked for. Choose automatic or WebGPU in the settings.",
  };
}

/** The setting's value as a forced renderer: "webgpu" or "webgl2"; "auto" or none: null (choose). */
export function rendererSetting(value: string | null): Renderer | null {
  if (value === null || value === "" || value === "auto") return null;
  if (value === "webgpu" || value === "webgl2") return value;
  throw new Error(`renderer: ${value} is not auto, webgpu or webgl2`);
}

/** For the viewer: the device (or context) was lost, so nothing is drawn any more. */
export function lostMessage(lost: Lost): string {
  const why = lost.message ? `: ${lost.message}` : "";
  return `The graphics device stopped working (${lost.reason}${why}). Reload the page to draw again.`;
}
