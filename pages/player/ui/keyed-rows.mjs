// Rows kept by key across updates, so a row under the pointer stays the same element and keeps
// its hover.
//   rows.update(items) -> {handles in the items' order, changed: whether that order changed}

export class KeyedRows {
  #kept = new Map(); // key -> handle
  #order = [];
  #make;
  #write;
  #key;

  constructor({ make, update }, key) {
    this.#make = make;
    this.#write = update;
    this.#key = key;
  }

  update(items) {
    const next = new Map();
    for (const item of items) {
      const key = this.#key(item);
      const handle = this.#kept.get(key) ?? this.#make(item);
      this.#write(handle, item);
      next.set(key, handle);
    }
    const order = [...next.values()];
    const changed =
      order.length !== this.#order.length || order.some((h, i) => h !== this.#order[i]);
    this.#kept = next;
    this.#order = order;
    return { handles: order, changed };
  }
}
