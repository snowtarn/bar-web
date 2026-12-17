// The events waiting to be sent, cut into numbered OTLP batches. When it is full the oldest go,
// and the next batch says how many. A missing number is a batch that did not arrive.

import { logRecord, logsRequest } from "./otlp.mjs";

export const MAX_EVENTS = 200;
const MAX_BATCH_BYTES = 16 * 1024; // a few detailed errors (error-detail.mjs CAPS)
export const MAX_BATCH_EVENTS = 50;

export class Outbox {
  constructor({ maxEvents = MAX_EVENTS } = {}) {
    this.maxEvents = maxEvents;
    this.events = []; // {event, ms}
    this.dropped = 0;
    this.seq = 0; // the next batch's number
  }

  get length() {
    return this.events.length;
  }

  push(event, ms) {
    this.events.push({ event, ms });
    if (this.events.length > this.maxEvents) {
      this.events.shift();
      this.dropped++;
    }
  }

  clear() {
    this.events = [];
    this.dropped = 0;
  }

  // An event that alone exceeds `maxBytes` is dropped and counted, and so is a batch
  // `admit(bytes)` refuses (it gets no number).
  take(session, context, { maxBytes = MAX_BATCH_BYTES, admit = () => true } = {}) {
    const batches = [];
    while (this.events.length > 0) {
      const batch = this.nextBatch(session, context, maxBytes);
      if (batch === null) continue;
      if (admit(batch.body.length)) {
        batches.push(batch);
        this.seq++;
        this.dropped = 0;
      } else this.dropped += batch.events;
    }
    return batches;
  }

  nextBatch(session, context, maxBytes) {
    const batch = { dropped: this.dropped, seq: this.seq };
    const records = [];
    let body = null;
    while (this.events.length > 0 && records.length < MAX_BATCH_EVENTS) {
      const { event, ms } = this.events[0];
      records.push(logRecord(event, ms));
      const text = JSON.stringify(logsRequest(session, context, records, batch));
      if (text.length > maxBytes) {
        records.pop();
        if (records.length === 0) this.dropOne();
        break;
      }
      body = text;
      this.events.shift();
    }
    if (body === null) return null;
    return { body, events: records.length, seq: this.seq };
  }

  dropOne() {
    this.events.shift();
    this.dropped++;
  }
}
