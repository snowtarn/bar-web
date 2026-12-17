// Sends debug log entries in batches, at most one in flight, so logging never competes
// with playback. A refusal by the server stops it for good (docs/interface-guide.md).

import { BoundedQueue } from "./queue.mjs";

const MAX_TEXT = 2000;

export function serialise(entry) {
  const cut = (_key, value) =>
    typeof value === "string" && value.length > MAX_TEXT
      ? `${value.slice(0, MAX_TEXT)}... (${value.length} characters)`
      : value;
  try {
    return JSON.stringify(entry, cut);
  } catch (error) {
    return JSON.stringify({ kind: "unserialisable", of: entry?.kind, error: `${error}` });
  }
}

export class Batcher {
  // sender: { send(text) -> Promise<{ok, status}>, last(text) }
  constructor(
    sender,
    {
      intervalMs = 500,
      maxBatchBytes = 48 * 1024,
      schedule = (fn, ms) => setTimeout(fn, ms),
      queue,
    } = {},
  ) {
    this.sender = sender;
    this.intervalMs = intervalMs;
    this.maxBatchBytes = maxBatchBytes;
    this.schedule = schedule;
    this.queue = queue ?? new BoundedQueue();
    this.stopped = null; // the status that stopped it
    this.sending = false;
    this.timer = null;
    this.onStop = null;
  }

  add(entry) {
    if (this.stopped !== null) return;
    this.queue.push(serialise(entry));
    this.arm();
  }

  arm() {
    if (this.timer !== null || this.sending) return;
    this.timer = this.schedule(() => {
      this.timer = null;
      this.flush();
    }, this.intervalMs);
  }

  async flush() {
    if (this.stopped !== null || this.sending || this.queue.length === 0) return;
    this.sending = true;
    try {
      const result = await this.sender.send(this.nextBatch());
      if (!result.ok && result.refused) this.stop(result.status);
    } finally {
      this.sending = false;
      if (this.queue.length > 0) this.arm();
    }
  }

  // By the route that works while the page unloads.
  flushNow() {
    while (this.stopped === null && this.queue.length > 0) this.sender.last(this.nextBatch());
  }

  stop(status) {
    this.stopped = status;
    this.onStop?.(status);
  }

  nextBatch() {
    const dropped = this.queue.takeDropped();
    const lines = this.queue.take(this.maxBatchBytes);
    if (dropped > 0) lines.unshift(serialise({ kind: "dropped", count: dropped }));
    return `${lines.join("\n")}\n`;
  }
}
