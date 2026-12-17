// GPU start-up: a WebGPU adapter and device, with the optional
// features the renderer uses where the adapter has them, or why there is none.
// The reasons are told apart because their fixes differ: a page served without
// HTTPS is the site's to fix; a browser without WebGPU, or one that offers no
// adapter for this device, is not.

/**
 * Used when the adapter has them: BC textures, the phone set's ASTC and ETC2
 * textures, timestamp queries (the benchmarks' GPU times).
 */
export const OPTIONAL_FEATURES: readonly GPUFeatureName[] = [
  "texture-compression-bc",
  "texture-compression-astc",
  "texture-compression-etc2",
  "timestamp-query",
];

export type GpuReason =
  | "insecure-context"
  | "no-webgpu"
  | "no-adapter"
  | "adapter-failed"
  | "device-failed";

export interface OpenedGpu {
  ok: true;
  adapter: GPUAdapter;
  device: GPUDevice;
  features: GPUFeatureName[];
}

export interface GpuFailure {
  ok: false;
  reason: GpuReason;
  detail: string;
}

/** What the page offers: whether it is a secure context, and navigator.gpu. */
export interface GpuEnvironment {
  secureContext: boolean;
  gpu: GPU | undefined;
}

/** This page's. */
export function pageGpu(): GpuEnvironment {
  return { secureContext: globalThis.isSecureContext === true, gpu: globalThis.navigator?.gpu };
}

export async function openGpu(
  env: GpuEnvironment = pageGpu(),
  wanted: readonly GPUFeatureName[] = OPTIONAL_FEATURES,
): Promise<OpenedGpu | GpuFailure> {
  if (!env.secureContext)
    return failed("insecure-context", "not a secure context (HTTPS or localhost)");
  if (!env.gpu) return failed("no-webgpu", "navigator.gpu is missing");
  let adapter: GPUAdapter | null;
  try {
    adapter = await env.gpu.requestAdapter();
  } catch (error) {
    return failed("adapter-failed", `${error}`);
  }
  if (!adapter) return failed("no-adapter", "requestAdapter() gave no adapter");
  const features = wanted.filter((f) => adapter.features.has(f));
  try {
    const device = await adapter.requestDevice({ requiredFeatures: features });
    return { ok: true, adapter, device, features };
  } catch (error) {
    return failed("device-failed", `${error}`);
  }
}

function failed(reason: GpuReason, detail: string): GpuFailure {
  return { ok: false, reason, detail };
}
