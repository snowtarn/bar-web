// The last lines of the debug log for the feedback form to offer, kept small because the
// person is shown them.

export class Tail {
  constructor({ maxLines = 30, maxLineChars = 400, maxChars = 6000 } = {}) {
    this.maxLines = maxLines;
    this.maxLineChars = maxLineChars;
    this.maxChars = maxChars;
    this.lines = [];
  }

  push(line) {
    const cut = line.length > this.maxLineChars ? `${line.slice(0, this.maxLineChars)}…` : line;
    this.lines.push(cut);
    if (this.lines.length > this.maxLines) this.lines.shift();
  }

  text() {
    const kept = [];
    let chars = 0;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      chars += this.lines[i].length + 1;
      if (chars > this.maxChars) break;
      kept.unshift(this.lines[i]);
    }
    return kept.join("\n");
  }
}
