// Log lines waiting to be sent, bounded in count and bytes: the oldest go first, counted.

export class BoundedQueue {
  constructor({ maxLines = 500, maxBytes = 256 * 1024 } = {}) {
    this.maxLines = maxLines;
    this.maxBytes = maxBytes;
    this.lines = [];
    this.bytes = 0;
    this.dropped = 0;
  }

  get length() {
    return this.lines.length;
  }

  push(line) {
    this.lines.push(line);
    this.bytes += line.length;
    while (this.lines.length > this.maxLines || this.bytes > this.maxBytes) {
      this.bytes -= this.lines.shift().length;
      this.dropped++;
    }
  }

  // At least one line, even over `maxBytes`.
  take(maxBytes) {
    let bytes = 0;
    let count = 0;
    while (
      count < this.lines.length &&
      (count === 0 || bytes + this.lines[count].length <= maxBytes)
    )
      bytes += this.lines[count++].length;
    this.bytes -= bytes;
    return this.lines.splice(0, count);
  }

  takeDropped() {
    const n = this.dropped;
    this.dropped = 0;
    return n;
  }
}
