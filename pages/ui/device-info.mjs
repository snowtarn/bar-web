// The device as the browser describes it, for the information view (about-model.mjs) and
// the feedback form's attachment: the same block on every page.

function heapOf(memory) {
  return memory
    ? { used: memory.usedJSHeapSize, total: memory.totalJSHeapSize, limit: memory.jsHeapSizeLimit }
    : null;
}

function networkOf(connection) {
  if (!connection?.effectiveType) return null;
  const down = connection.downlink ? `, ${connection.downlink} Mbit/s` : "";
  return `${connection.effectiveType}${down}`;
}

// Chromium-only values are left out elsewhere.
export function deviceInfo(env, profile, workerHeap) {
  const { navigator: nav, screen: scr } = env;
  return {
    userAgent: nav.userAgent,
    screen: `${scr.width}×${scr.height}`,
    viewport: `${env.innerWidth}×${env.innerHeight}`,
    pixelRatio: env.devicePixelRatio,
    cores: nav.hardwareConcurrency ?? null,
    memoryGb: nav.deviceMemory ?? null,
    profile: profile ? `${profile.name} (${profile.why.join(", ") || profile.by})` : null,
    heap: heapOf(env.performance.memory),
    workerHeap,
    isolated: env.crossOriginIsolated ?? null,
    network: networkOf(nav.connection),
  };
}
