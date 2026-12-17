// The memory a page uses while it runs, sampled with the browser's own measurement
// (performance.measureUserAgentSpecificMemory: the page, its workers, their wasm
// memories; only on a cross-origin isolated page, and not in the headless shell), one
// sample after another, so that the peak of a run is seen and not only its end.

interface MemorySample {
  atMs: number; // since sampling started
  bytes: number;
}

interface MemoryReport {
  samples: MemorySample[];
  peakBytes: number | null;
  unavailable?: string; // why the browser gave no measurement
}

// What a page can be asked: the measurement's total bytes, or why there is none.
export type Measure = () => Promise<{ bytes?: number; unavailable?: string }>;

export function peakOf(samples: MemorySample[]): number | null {
  return samples.length === 0 ? null : Math.max(...samples.map((s) => s.bytes));
}

// Runs in the page.
export async function measureInPage(): Promise<{ bytes?: number; unavailable?: string }> {
  const measure = (
    performance as Performance & {
      measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    }
  ).measureUserAgentSpecificMemory;
  if (!measure) return { unavailable: "no performance.measureUserAgentSpecificMemory" };
  if (!globalThis.crossOriginIsolated) return { unavailable: "the page is not isolated" };
  try {
    return { bytes: (await measure.call(performance)).bytes };
  } catch (error) {
    return { unavailable: String(error) };
  }
}

// Samples until stopped, waiting `pauseMs` between one measurement's end and the next.
export function startMemorySampler(
  measure: Measure,
  pauseMs: number,
  now = () => Date.now(),
): { stop: () => Promise<MemoryReport> } {
  const started = now();
  const samples: MemorySample[] = [];
  let unavailable: string | undefined;
  let running = true;
  let wake = () => {};
  const loop = (async () => {
    while (running) {
      const got = await measure().catch((e) => ({ unavailable: String(e), bytes: undefined }));
      if (got.bytes !== undefined) samples.push({ atMs: now() - started, bytes: got.bytes });
      else unavailable = got.unavailable; // the latest reason (a first one may be a navigation)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, pauseMs);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  })();
  return {
    stop: async () => {
      running = false;
      wake();
      await loop;
      const report: MemoryReport = { samples, peakBytes: peakOf(samples) };
      return samples.length === 0 && unavailable ? { ...report, unavailable } : report;
    },
  };
}
