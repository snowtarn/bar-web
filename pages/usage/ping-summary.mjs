// Round trips of a connection, kept between the reporter's minutes and sent as one `ping` event
// a minute: median, 95th percentile, largest and how many, never one event a sample.

import { sampling, track } from "./track.mjs";

export class PingSamples {
  constructor() {
    this.values = [];
  }

  add(ms) {
    if (Number.isFinite(ms) && ms > 0) this.values.push(ms);
  }

  // The summary of the samples since the last one, or null without any.
  take() {
    const sorted = this.values.splice(0).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const at = (q) =>
      Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
    return {
      median_ms: at(0.5),
      p95_ms: at(0.95),
      max_ms: Math.round(sorted[sorted.length - 1]),
      samples: sorted.length,
    };
  }
}

// Sends `samples`' summary for `link` over `via` every reporter minute; returns the stop.
export function trackPings(link, via, samples, trackEvent = track) {
  return sampling(() => {
    const summary = samples.take();
    if (summary) trackEvent("ping", { link, via, ...summary });
  });
}
