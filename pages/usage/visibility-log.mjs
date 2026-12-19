// The page's visibility over time, so that a stall can say whether the page was hidden when it
// began and how often it was hidden or shown while it lasted: a background tab's gap, a real
// freeze and a stall the viewer switched away from read apart.

const KEPT = 64; // changes remembered; a stall spans a few at most

export class VisibilityLog {
  constructor(hidden) {
    this.initial = hidden;
    this.changes = []; // { at, hidden }, oldest first
  }

  note(hidden, at) {
    if (hidden === this.hiddenAt(Number.POSITIVE_INFINITY)) return;
    this.changes.push({ at, hidden });
    if (this.changes.length > KEPT) {
      this.initial = this.changes[0].hidden;
      this.changes.shift();
    }
  }

  hiddenAt(time) {
    let hidden = this.initial;
    for (const change of this.changes) if (change.at <= time) hidden = change.hidden;
    return hidden;
  }

  // The stall event's fields for a stall from `start` to `end` (performance.now() times).
  during(start, end) {
    const shifts = this.changes.filter((c) => c.at > start && c.at <= end).length;
    return { hidden: this.hiddenAt(start), shifts };
  }
}
