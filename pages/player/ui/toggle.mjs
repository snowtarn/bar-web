// The toggle rule: the same control again returns to the state from before. Any other change of
// that state forgets it, so a later second tap does not jump back to a stale state.

export class Toggle {
  constructor() {
    this.active = null; // {key, before}
  }

  // {undo: true, before} for the same choice again, else {undo: false}.
  choose(key, before) {
    if (this.active && this.active.key === key) {
      const was = this.active.before;
      this.active = null;
      return { undo: true, before: was };
    }
    this.active = { key, before };
    return { undo: false };
  }

  isActive(key) {
    return this.active !== null && this.active.key === key;
  }

  forget() {
    this.active = null;
  }
}

// The undo stack behind Escape on laptops.
export class UndoStack {
  constructor(limit = 20) {
    this.limit = limit;
    this.items = []; // {key, undo}
  }

  push(key, undo) {
    this.drop(key);
    this.items.push({ key, undo });
    if (this.items.length > this.limit) this.items.shift();
  }

  drop(key) {
    this.items = this.items.filter((i) => i.key !== key);
  }

  undoLatest() {
    const item = this.items.pop();
    if (!item) return false;
    item.undo();
    return true;
  }
}
