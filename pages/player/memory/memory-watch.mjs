// The page's memory sampled over time (memory=1; docs/safari.md). Scripts read it as
// pageMemory() (memory-run.ts).

const SAMPLE_MS = 1000;
const MEASURE_EVERY = 10; // samples between two measureUserAgentSpecificMemory calls
const KEEP = 7200; // samples kept: two hours

const MB = 1024 * 1024;
const mb = (bytes) => (bytes == null ? null : Math.round(bytes / MB));

// `ua`: the last browser measure ({bytes, parts}) or null.
export function sampleOf(sources, seconds, ua) {
  const viewer = sources.viewer();
  return {
    t: seconds,
    wasmMb: mb(sources.memory()?.buffer.byteLength),
    gpuMb: mb(viewer?.gpuMemory?.total),
    jsHeapMb: mb(sources.jsHeap?.()),
    uaMb: mb(ua?.bytes),
    uaParts: ua?.parts ?? null,
    frame: viewer?.units.frame ?? null,
    units: viewer?.units.count ?? null,
    page: sources.census ? { ...sources.census } : null,
    worker: sources.workerCensus?.() ?? null,
  };
}

export function growthsOf(samples) {
  return samples.filter((s, i) => i === 0 || s.wasmMb !== samples[i - 1].wasmMb);
}

export function largestParts(breakdown, count = 4) {
  return [...(breakdown ?? [])]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, count)
    .map((part) => {
      const where = part.attribution?.[0];
      const name = where
        ? `${where.scope ?? ""} ${String(where.url ?? "")
            .split("/")
            .pop()}`
        : "shared";
      return { name: name.trim(), mb: mb(part.bytes) };
    });
}

// Chrome only, and only when cross-origin isolated; counts workers too.
async function measured(scope) {
  if (!scope.crossOriginIsolated || !scope.performance?.measureUserAgentSpecificMemory) return null;
  try {
    const result = await scope.performance.measureUserAgentSpecificMemory();
    return { bytes: result.bytes, parts: largestParts(result.breakdown) };
  } catch {
    return null;
  }
}

// sources: getters {memory, viewer, census?, workerCensus?, jsHeap?}
export function watchMemory(sources, { scope = globalThis, everyMs = SAMPLE_MS } = {}) {
  const samples = [];
  const started = scope.performance.now();
  let ua = null;
  let count = 0;
  const timer = setInterval(() => {
    if (count++ % MEASURE_EVERY === 0) measured(scope).then((m) => (ua = m ?? ua));
    const seconds = Math.round((scope.performance.now() - started) / 1000);
    samples.push(sampleOf(sources, seconds, ua));
    if (samples.length > KEEP) samples.shift();
  }, everyMs);
  return {
    samples,
    // what pageMemory() gives
    report: (from = 0) => ({
      latest: samples.at(-1) ?? null,
      growths: growthsOf(samples).map(({ t, wasmMb }) => ({ t, wasmMb })),
      samples: samples.filter((s) => s.t >= from),
    }),
    stop: () => clearInterval(timer),
  };
}
