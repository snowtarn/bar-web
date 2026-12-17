// Safeguards against error spam: the first error of a signature goes out in full within the
// caps, every other one is counted and sent as "error_repeat" with the next batch. An error
// thrown every frame is so one event and one count a minute.

export const DETAILED_PER_SESSION = 10;
export const DETAILED_PER_MINUTE = 3;
export const MAX_REPEAT_EVENTS = 10;
const MINUTE_S = 60;

export class ErrorLimit {
  constructor() {
    this.seen = new Map(); // sig -> {kind, detailed, pending, first, last}
    this.detailed = 0;
    this.minute = -1;
    this.inMinute = 0;
  }

  // Whether the error goes out in full. `seconds` since the page opened.
  admit(sig, kind, seconds) {
    const entry = this.seen.get(sig) ?? { kind, detailed: false, pending: 0, first: seconds };
    this.seen.set(sig, entry);
    entry.last = seconds;
    if (!entry.detailed && this.withinCaps(seconds)) {
      entry.detailed = true;
      this.detailed++;
      this.inMinute++;
      return true;
    }
    entry.pending++;
    return false;
  }

  withinCaps(seconds) {
    const minute = Math.floor(seconds / MINUTE_S);
    if (minute !== this.minute) {
      this.minute = minute;
      this.inMinute = 0;
    }
    return this.detailed < DETAILED_PER_SESSION && this.inMinute < DETAILED_PER_MINUTE;
  }

  // Past MAX_REPEAT_EVENTS the rest are summed under the signature "other".
  repeats() {
    const pending = [...this.seen].filter(([, entry]) => entry.pending > 0);
    const events = pending.map(([sig, { kind, pending: count, first, last }]) => ({
      name: "error_repeat",
      sig,
      kind,
      count,
      first: Math.round(first),
      last: Math.round(last),
    }));
    for (const [, entry] of pending) entry.pending = 0;
    if (events.length <= MAX_REPEAT_EVENTS) return events;
    const rest = events.slice(MAX_REPEAT_EVENTS - 1);
    const other = {
      name: "error_repeat",
      sig: "other",
      kind: "error",
      count: rest.reduce((sum, e) => sum + e.count, 0),
      first: Math.min(...rest.map((e) => e.first)),
      last: Math.max(...rest.map((e) => e.last)),
    };
    return [...events.slice(0, MAX_REPEAT_EVENTS - 1), other];
  }
}
