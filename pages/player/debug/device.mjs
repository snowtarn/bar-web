// The device and the renderer, as one log entry each.

export function describeDevice({
  navigator,
  screen,
  window,
  performance = globalThis.performance,
}) {
  const connection = navigator.connection;
  return {
    kind: "device",
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
    screen: [screen.width, screen.height],
    viewport: [window.innerWidth, window.innerHeight],
    pixelRatio: window.devicePixelRatio,
    cores: navigator.hardwareConcurrency ?? null,
    deviceMemoryGb: navigator.deviceMemory ?? null,
    crossOriginIsolated: window.crossOriginIsolated ?? null,
    secureContext: window.isSecureContext ?? null,
    connection: connection
      ? {
          type: connection.effectiveType,
          downlinkMbps: connection.downlink,
          rttMs: connection.rtt,
          saveData: connection.saveData,
        }
      : null,
    timeOrigin: performance.timeOrigin,
  };
}

export function describeRenderer(viewer, { adapter, choice, gpu }) {
  return {
    kind: "renderer",
    renderer: choice?.renderer ?? null,
    why: choice?.message ?? null,
    webgpu: choice?.webgpu ?? null,
    adapter,
    gpu: gpu ?? null,
    textureCompressionBc: viewer.supportsBc ?? null,
    maxTextureSize: viewer.maxTextureSize ?? null,
  };
}
