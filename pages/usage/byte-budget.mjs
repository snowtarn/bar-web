// How many bytes of events a page load may send, so that a page that goes wrong cannot push
// much data. A minute of watching is about 1 kB, a detailed error up to 7 kB (docs/telemetry.md).

const BYTES_PER_MINUTE = 32 * 1024;
const BYTES_PER_SESSION = 256 * 1024;
const MINUTE_MS = 60_000;

export class ByteBudget {
  constructor({ perMinute = BYTES_PER_MINUTE, perSession = BYTES_PER_SESSION } = {}) {
    this.perMinute = perMinute;
    this.perSession = perSession;
    this.sent = 0;
    this.minute = -1;
    this.inMinute = 0;
  }

  take(bytes, now) {
    const minute = Math.floor(now / MINUTE_MS);
    if (minute !== this.minute) {
      this.minute = minute;
      this.inMinute = 0;
    }
    if (this.sent + bytes > this.perSession || this.inMinute + bytes > this.perMinute) return false;
    this.sent += bytes;
    this.inMinute += bytes;
    return true;
  }
}
