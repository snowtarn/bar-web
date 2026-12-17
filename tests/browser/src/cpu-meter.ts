// What a page cost the CPU in a phase, from Chromium's own counters
// read through the DevTools protocol at the phase's start and end:
//   - the page's Performance.getMetrics: ThreadTime (its main thread's CPU
//     time), ProcessTime (the whole renderer process: the main thread, the
//     workers, the audio rendering thread, the compositor), TaskDuration and
//     ScriptDuration (the main thread's tasks and scripts);
//   - SystemInfo.getProcessInfo: every other process by type (the GPU process,
//     the browser, an audio service where the browser has one), renderers left
//     out (other tabs' too).
// Workers have no Performance domain: their share is in ProcessTime less ThreadTime.
import type { Page } from "playwright-core";
import type { Session } from "./heap-usage.ts";
import type { TargetChannel } from "./target-channel.ts";

const PAGE_METRICS = ["ThreadTime", "ProcessTime", "TaskDuration", "ScriptDuration"];

export type Reading = Record<string, number>; // seconds by metric or process type

export interface PhaseCpu {
  page: Reading; // PAGE_METRICS, seconds in the phase
  processes: Reading; // other processes' CPU seconds in the phase, by type
}

// The metrics we keep from a Performance.getMetrics answer.
export function pageReading(metrics: { name: string; value: number }[]): Reading {
  const out: Reading = {};
  for (const m of metrics) if (PAGE_METRICS.includes(m.name)) out[m.name] = m.value;
  return out;
}

// CPU seconds by process type, renderers left out.
export function processReading(info: { type: string; cpuTime: number }[]): Reading {
  const out: Reading = {};
  for (const p of info) if (p.type !== "renderer") out[p.type] = (out[p.type] ?? 0) + p.cpuTime;
  return out;
}

// What was spent between two readings (a key only in `after` counts from 0).
export function spent(before: Reading, after: Reading): Reading {
  const out: Reading = {};
  for (const [key, value] of Object.entries(after)) out[key] = value - (before[key] ?? 0);
  return out;
}

export class CpuMeter {
  private readonly page: Page;
  private browserSession: Session | null = null;
  private enabled = false;
  private start: { page: Reading; processes: Reading } | null = null;

  constructor(page: Page) {
    this.page = page;
  }

  async begin(channel: TargetChannel): Promise<void> {
    this.start = await this.read(channel);
  }

  async end(channel: TargetChannel): Promise<PhaseCpu> {
    const now = await this.read(channel);
    const from = this.start ?? now;
    return { page: spent(from.page, now.page), processes: spent(from.processes, now.processes) };
  }

  private async read(channel: TargetChannel): Promise<{ page: Reading; processes: Reading }> {
    if (!this.enabled) await channel.call("Performance.enable");
    this.enabled = true;
    const { metrics } = await channel.call<{ metrics: { name: string; value: number }[] }>(
      "Performance.getMetrics",
    );
    return { page: pageReading(metrics), processes: await this.processes() };
  }

  private async processes(): Promise<Reading> {
    try {
      this.browserSession ??= (await this.page
        .context()
        .browser()
        ?.newBrowserCDPSession()) as unknown as Session;
      const { processInfo } = (await this.browserSession.send("SystemInfo.getProcessInfo")) as {
        processInfo: { type: string; cpuTime: number }[];
      };
      return processReading(processInfo);
    } catch {
      return {}; // a browser without the call
    }
  }
}
