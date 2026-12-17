// Decoded sounds, fetched on first use and kept, least recently used dropped past a byte budget.
// Fetching waits on ready(): the stream comes first. A sound not yet decoded is skipped, not
// played late.

const DEFAULT_CONCURRENCY = 2;
// About 100 weapon sounds of 2 s at 48 kHz; the 8v8 plays 253 sounds in all, a minute of it
// far fewer.
export const DEFAULT_BUDGET_BYTES = 32 << 20;
export const PHONE_BUDGET_BYTES = 16 << 20;

export class SoundBank {
  constructor({ read, decode, ready = () => true, concurrency, budgetBytes } = {}) {
    this.read = read;
    this.decode = decode;
    this.ready = ready;
    this.concurrency = concurrency ?? DEFAULT_CONCURRENCY;
    this.budgetBytes = budgetBytes ?? DEFAULT_BUDGET_BYTES;
    this.buffers = new Map(); // file -> AudioBuffer, oldest use first
    this.queue = []; // files waiting to be fetched, in order
    this.pending = new Set(); // queued or in flight
    this.failed = new Set();
    this.inFlight = 0;
    this.stats = { requested: 0, loaded: 0, failed: 0, fetchedBytes: 0, decodedBytes: 0 };
  }

  get(file) {
    const buffer = this.buffers.get(file);
    if (buffer) {
      this.buffers.delete(file); // most recently used last
      this.buffers.set(file, buffer);
      return buffer;
    }
    this.request(file);
    return null;
  }

  request(file) {
    if (!file || this.pending.has(file) || this.failed.has(file) || this.buffers.has(file)) return;
    this.pending.add(file);
    this.queue.push(file);
    this.stats.requested++;
    this.pump();
  }

  // Called again each drawn frame.
  pump() {
    while (this.queue.length > 0 && this.inFlight < this.concurrency && this.ready()) {
      const file = this.queue.shift();
      this.inFlight++;
      this.load(file).finally(() => {
        this.inFlight--;
        this.pending.delete(file);
        this.pump();
      });
    }
  }

  async load(file) {
    try {
      const bytes = await this.read(file);
      if (!bytes) throw new Error(`no ${file} in the recording's assets`);
      this.stats.fetchedBytes += bytes.byteLength;
      this.keep(file, await this.decode(bytes));
      this.stats.loaded++;
    } catch (error) {
      this.failed.add(file);
      this.stats.failed++;
      this.lastError = `${error?.message ?? error}`;
      console.error(`sound: ${file} could not be loaded: ${this.lastError}`);
    }
  }

  keep(file, buffer) {
    this.buffers.set(file, buffer);
    this.stats.decodedBytes += bytesOf(buffer);
    for (const [old, b] of this.buffers) {
      if (this.stats.decodedBytes <= this.budgetBytes || old === file) break;
      this.buffers.delete(old);
      this.stats.decodedBytes -= bytesOf(b);
    }
  }
}

function bytesOf(buffer) {
  return buffer.length * buffer.numberOfChannels * 4;
}
