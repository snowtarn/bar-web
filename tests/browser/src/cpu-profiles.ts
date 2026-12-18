// V8 CPU profiles of a page and of every worker of its origin (the engine's threads included),
// from when the page starts until it reports: each target is attached as soon as it shows
// (targets are looked for every POLL_MS) and sampled every SAMPLE_US. Written as .cpuprofile
// files, which Chrome's DevTools Performance panel opens, with a summary of each target's
// functions by self time for the report.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { type Session, targetsOf } from "./heap-usage.ts";
import { TargetChannel } from "./target-channel.ts";

const POLL_MS = 200;
const SAMPLE_US = 1000;
const LISTED = 25;

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
}

export interface CpuProfile {
  nodes: { id: number; callFrame: CallFrame }[];
  samples?: number[];
  timeDeltas?: number[];
  startTime: number;
  endTime: number;
}

export interface FunctionTime {
  name: string; // the function, with its script's file name and line
  ms: number;
}

export interface TargetProfile {
  type: string; // page or worker
  url: string;
  file: string; // the .cpuprofile, in the folder given to stop()
  sampledMs: number;
  idleMs: number; // V8's (idle) node: waiting, not running JavaScript or WebAssembly
  top: FunctionTime[];
}

const IDLE = new Set(["(idle)", "(program)", "(garbage collector)"]);

// A frame as one name: "function file:line", or V8's own nodes as they are.
function frameName({ functionName, url, lineNumber }: CallFrame): string {
  if (!url) return functionName || "(anonymous)";
  const file = url.split(/[?#]/)[0].split("/").at(-1);
  return `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
}

// The time spent in each function itself (its samples' time), most first.
export function selfTimes(profile: CpuProfile, listed = LISTED): FunctionTime[] {
  const nameOf = new Map(profile.nodes.map((n) => [n.id, frameName(n.callFrame)]));
  const ms = new Map<string, number>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  for (let i = 0; i < samples.length; i++) {
    const name = nameOf.get(samples[i]) ?? "(unknown)";
    ms.set(name, (ms.get(name) ?? 0) + (deltas[i] ?? 0) / 1000);
  }
  return [...ms]
    .map(([name, t]) => ({ name, ms: Math.round(t) }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, listed);
}

// Sampled and idle time of a profile, in milliseconds.
export function sampledTime(profile: CpuProfile): { sampledMs: number; idleMs: number } {
  const idle = selfTimes(profile, Number.POSITIVE_INFINITY)
    .filter((f) => f.name === "(idle)")
    .reduce((sum, f) => sum + f.ms, 0);
  return { sampledMs: Math.round((profile.endTime - profile.startTime) / 1000), idleMs: idle };
}

// The busy functions only: V8's idle, program and collector nodes left out.
const busy = (times: FunctionTime[]): FunctionTime[] => times.filter((f) => !IDLE.has(f.name));

export class CpuProfiles {
  private readonly page: Page;
  private readonly url: string;
  private session: Session | null = null;
  private readonly channels = new Map<string, Promise<TargetChannel | null>>();
  private polling: ReturnType<typeof setTimeout> | null = null;

  constructor(page: Page, url: string) {
    this.page = page;
    this.url = url;
  }

  async start(): Promise<void> {
    this.session = (await this.page.context().newCDPSession(this.page)) as unknown as Session;
    await this.attachNew();
    this.poll();
  }

  // Stops every profile and writes them into `dir`; their summaries.
  async stop(dir: string): Promise<TargetProfile[]> {
    if (this.polling) clearTimeout(this.polling);
    this.polling = null;
    const profiles: TargetProfile[] = [];
    let n = 0;
    for (const channel of await Promise.all(this.channels.values())) {
      if (!channel) continue;
      const stopped = await channel
        .call<{ profile: CpuProfile }>("Profiler.stop")
        .catch(() => null); // a worker that ended took its profile with it
      if (!stopped) continue;
      const file = `${++n}-${channel.info.type}.cpuprofile`;
      writeFileSync(join(dir, file), JSON.stringify(stopped.profile));
      profiles.push({
        type: channel.info.type,
        url: channel.info.url,
        file,
        ...sampledTime(stopped.profile),
        top: busy(selfTimes(stopped.profile, LISTED + IDLE.size)).slice(0, LISTED),
      });
    }
    return profiles;
  }

  private poll(): void {
    this.polling = setTimeout(async () => {
      await this.attachNew().catch(() => {});
      if (this.polling) this.poll();
    }, POLL_MS);
  }

  private async attachNew(): Promise<void> {
    const session = this.session as Session;
    const { targetInfos } = (await session.send("Target.getTargets")) as {
      targetInfos: { targetId: string; type: string; url: string }[];
    };
    for (const info of targetsOf(targetInfos, this.url))
      if (!this.channels.has(info.targetId))
        this.channels.set(info.targetId, profiling(session, info));
    await Promise.all(this.channels.values());
  }
}

// A target attached and sampling; null when it went away first.
async function profiling(
  session: Session,
  info: { targetId: string; type: string; url: string },
): Promise<TargetChannel | null> {
  try {
    const channel = await TargetChannel.attach(session, info);
    await channel.call("Profiler.enable");
    await channel.call("Profiler.setSamplingInterval", { interval: SAMPLE_US });
    await channel.call("Profiler.start");
    return channel;
  } catch {
    return null;
  }
}
