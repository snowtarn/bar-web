// Frame times without vsync, over any backend: `frames` frames drawn back to
// back into an offscreen target of the canvas's size, waiting for the GPU
// after each (the summary), the part of it spent in JavaScript (cpu: reading,
// building, uploading and encoding), then the same number of frames with up
// to two in flight (throughputMs: the mean time per frame when the GPU's round
// trip is overlapped), and the GPU's own time of both (if it has a timer).

import { FrameStats, type Summary } from "../diagnostics/frame-stats.ts";
import type { ReadProfile, ReadSummary } from "../diagnostics/read-profile.ts";
import type { Backend, DrawTarget, FrameTimer } from "../frame/backend.ts";
import type { Frame } from "../frame/frame.ts";

/** Frame times drawn back to back (Viewer.benchmark). */
export interface Benchmark extends Summary {
  cpu: Summary; // the JavaScript part of each frame
  throughputMs: number; // mean per frame with up to two frames in flight
  reads: ReadSummary; // the new simulation frames read meanwhile, by phase
  // The GPU's own time per frame (timestamp queries; null if the device has
  // none): back to back, and with up to two frames in flight.
  gpu: Summary | null;
  gpuInFlight: Summary | null;
}

/** What is benchmarked: building and uploading a frame at a time, and the reads' profile. */
export interface Benched {
  prepare(now: number): Frame;
  readonly profile: ReadProfile;
}

// `beforeFrame` runs before each frame, outside the times (a FramePulse).
export async function benchmark(
  benched: Benched,
  backend: Backend,
  frames: number,
  beforeFrame: () => void,
): Promise<Benchmark> {
  const target = backend.offscreen();
  try {
    const timer = backend.timer(frames);
    const backToBack = await drawBackToBack(benched, backend, target, frames, beforeFrame);
    const gpu = await summaryOfTimer(timer);
    const inFlightTimer = backend.timer(frames);
    const throughputMs = await throughput(benched, backend, target, frames, beforeFrame);
    const gpuInFlight = await summaryOfTimer(inFlightTimer);
    return { ...backToBack, throughputMs, gpu, gpuInFlight };
  } finally {
    target.destroy();
  }
}

async function drawBackToBack(
  benched: Benched,
  backend: Backend,
  target: DrawTarget,
  frames: number,
  beforeFrame: () => void,
): Promise<Summary & { cpu: Summary; reads: ReadSummary }> {
  const stats = new FrameStats(frames);
  const cpu = new FrameStats(frames);
  const { profile } = benched;
  profile.reset();
  const before = backend.paletteUploads;
  for (let i = 0; i < frames; i++) {
    beforeFrame();
    const started = performance.now();
    backend.render(benched.prepare(performance.now()), target);
    cpu.add(performance.now() - started);
    await backend.idle();
    stats.add(performance.now() - started);
  }
  const after = backend.paletteUploads;
  profile.uploadBytes = after.bytes - before.bytes;
  profile.uploadCalls = after.calls - before.calls;
  return { ...stats.summary(), cpu: cpu.summary(), reads: profile.summary() };
}

async function throughput(
  benched: Benched,
  backend: Backend,
  target: DrawTarget,
  frames: number,
  beforeFrame: () => void,
): Promise<number> {
  const started = performance.now();
  let previous: Promise<void> = Promise.resolve();
  for (let i = 0; i < frames; i++) {
    beforeFrame();
    backend.render(benched.prepare(performance.now()), target);
    const done = backend.idle();
    await previous;
    previous = done;
  }
  await previous;
  return Math.round(((performance.now() - started) / Math.max(1, frames)) * 1000) / 1000;
}

async function summaryOfTimer(timer: FrameTimer | null): Promise<Summary | null> {
  if (!timer) return null;
  const durations = await timer.read();
  const stats = new FrameStats(durations.length);
  for (const ms of durations) stats.add(ms);
  return stats.summary();
}
