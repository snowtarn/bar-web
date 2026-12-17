// What a page and its workers allocate, by phase: the page calls
// `await window.allocMark(name)` where a phase of its run begins; the phase
// before ends. For each target (the page and the workers of its origin) the
// recorder keeps either V8's sampling heap profile of the phase, with the
// objects that were collected since included (so it is what was allocated, not
// what is left), or, in "buffers" mode, a tally of the ArrayBuffers and typed
// arrays made (buffer-tally.ts; their backing stores are outside the heap and
// not in the profile). "timeline" records neither (nothing is wrapped or
// profiled: the memory held, as found, is the whole result). "cpu" records the
// timeline and what the page cost the CPU in each phase (cpu-meter.ts). The mark "end" ends the last phase.
import type { Page } from "playwright-core";
import { installTally, type TallyRow } from "./buffer-tally.ts";
import { CpuMeter, type PhaseCpu } from "./cpu-meter.ts";
import { type Session, targetsOf } from "./heap-usage.ts";
import { SAMPLING_INTERVAL_BYTES, type SamplingProfile } from "./sampling-tables.ts";
import { TargetChannel, type TargetInfo } from "./target-channel.ts";

export type AllocMode = "sampling" | "buffers" | "timeline" | "cpu";

interface TargetAlloc {
  type: string;
  url: string;
  profile?: SamplingProfile;
  tally?: TallyRow[];
}

export interface PhaseAlloc {
  phase: string;
  targets: TargetAlloc[];
  cpu?: PhaseCpu; // mode "cpu"
}

const TIMELINE_MS = 500;

// One reading of a target's memory (Runtime.getHeapUsage), bytes.
export interface MemoryPoint {
  ms: number; // since the page was asked for
  phase: string | null;
  type: string; // page or worker
  heapUsed: number;
  heapTotal: number;
  backingStores: number; // ArrayBuffers' bytes, outside the heap
}

export class AllocRecorder {
  readonly phases: PhaseAlloc[] = [];
  readonly timeline: MemoryPoint[] = [];
  private readonly page: Page;
  private readonly url: string;
  private readonly mode: AllocMode;
  private session: (Session & { detach(): Promise<void> }) | null = null;
  private readonly channels = new Map<string, Promise<TargetChannel>>();
  private current: string | null = null;
  private readonly running = new Set<TargetChannel>(); // recording the current phase
  private started = Date.now();
  private polling: ReturnType<typeof setTimeout> | null = null;
  private readonly cpu: CpuMeter | null;

  constructor(page: Page, url: string, mode: AllocMode) {
    this.page = page;
    this.url = url;
    this.mode = mode;
    this.cpu = mode === "cpu" ? new CpuMeter(page) : null;
  }

  // Makes `window.allocMark` in the page (before it loads).
  async expose(): Promise<void> {
    await this.page.exposeFunction("allocMark", (name: string) => this.mark(name));
    this.started = Date.now();
    this.poll();
  }

  // The memory of every target every TIMELINE_MS: what is held between collections.
  private poll(): void {
    this.polling = setTimeout(async () => {
      await this.readMemory().catch(() => {});
      if (this.polling) this.poll();
    }, TIMELINE_MS);
  }

  private async readMemory(): Promise<void> {
    for (const channel of await this.open()) {
      const u = await channel
        .call<Record<string, number>>("Runtime.getHeapUsage")
        .catch(() => null);
      if (!u) continue;
      this.timeline.push({
        ms: Date.now() - this.started,
        phase: this.current,
        type: channel.info.type,
        heapUsed: u.usedSize ?? 0,
        heapTotal: u.totalSize ?? 0,
        backingStores: u.backingStorageSize ?? 0,
      });
    }
  }

  async mark(name: string): Promise<void> {
    if (this.current !== null) await this.endPhase(this.current);
    this.current = name === "end" ? null : name;
    if (this.current !== null) await this.beginPhase();
    else await this.close();
  }

  private async open(): Promise<TargetChannel[]> {
    this.session ??= (await this.page.context().newCDPSession(this.page)) as unknown as Session & {
      detach(): Promise<void>;
    };
    const { targetInfos } = (await this.session.send("Target.getTargets")) as {
      targetInfos: TargetInfo[];
    };
    for (const info of targetsOf(targetInfos, this.url))
      if (!this.channels.has(info.targetId))
        this.channels.set(info.targetId, TargetChannel.attach(this.session, info));
    const channels = await Promise.all([...this.channels.values()]);
    if (this.current !== null) for (const channel of channels) await this.begin(channel);
    return channels;
  }

  // Starts recording in a target that is not yet (one that came up in the middle of a phase too).
  private async begin(channel: TargetChannel): Promise<void> {
    if (this.running.has(channel)) return;
    this.running.add(channel);
    if (this.mode === "sampling") await this.startSampling(channel);
    else if (this.mode === "buffers") await this.startTally(channel);
  }

  private async beginPhase(): Promise<void> {
    const channels = await this.open();
    const page = channels.find((c) => c.info.type === "page");
    if (this.cpu && page) await this.cpu.begin(page);
  }

  private async endPhase(phase: string): Promise<void> {
    const targets: TargetAlloc[] = [];
    for (const channel of this.running) {
      const { type, url } = channel.info;
      if (this.mode === "sampling") {
        const { profile } = await channel.call<{ profile: SamplingProfile }>(
          "HeapProfiler.stopSampling",
        );
        targets.push({ type, url, profile });
      } else if (this.mode === "buffers") {
        targets.push({ type, url, tally: await this.endTally(channel) });
      } else {
        targets.push({ type, url });
      }
    }
    const page = [...this.running].find((c) => c.info.type === "page");
    const cpu = this.cpu && page ? await this.cpu.end(page) : undefined;
    this.running.clear();
    this.phases.push({ phase, targets, ...(cpu ? { cpu } : {}) });
  }

  private async startSampling(channel: TargetChannel): Promise<void> {
    await channel.call("HeapProfiler.startSampling", {
      samplingInterval: SAMPLING_INTERVAL_BYTES,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
  }

  private async startTally(channel: TargetChannel): Promise<void> {
    await evaluate(channel, `(${installTally})(); globalThis.__tally.begin()`);
  }

  private async endTally(channel: TargetChannel): Promise<TallyRow[]> {
    return (await evaluate(channel, "globalThis.__tally.end()")) as TallyRow[];
  }

  async close(): Promise<void> {
    if (this.polling) clearTimeout(this.polling);
    this.polling = null;
    for (const channel of await Promise.all(this.channels.values()))
      await channel.detach().catch(() => {});
    this.channels.clear();
    await this.session?.detach().catch(() => {});
    this.session = null;
  }
}

async function evaluate(channel: TargetChannel, expression: string): Promise<unknown> {
  const { result, exceptionDetails } = await channel.call<{
    result: { value?: unknown };
    exceptionDetails?: { text: string };
  }>("Runtime.evaluate", { expression, returnByValue: true });
  if (exceptionDetails) throw new Error(`in ${channel.info.url}: ${exceptionDetails.text}`);
  return result.value;
}
