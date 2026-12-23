// The rules of the page's toasts (toasts.mjs shows them):
//   info      goes by itself after INFO_MS;
//   warning   goes after WARNING_MS, or at a tap;
//   error     stays until dismissed, and can always be dismissed;
//   the same text while it shows is not repeated (its time starts again);
//   at most MAX_SHOWN at once: the oldest that is not an error goes first.

export const INFO_MS = 4000;
export const WARNING_MS = 12000;
export const MAX_SHOWN = 3;

const LIFETIME = { info: INFO_MS, warning: WARNING_MS, error: Number.POSITIVE_INFINITY };

export class ToastList {
  constructor() {
    this.shown = []; // {id, kind, text, until}, oldest first
    this.nextId = 1;
  }

  show({ kind = "info", text }, now) {
    if (!(kind in LIFETIME)) throw new Error(`toast: no kind ${kind}`);
    const until = now + LIFETIME[kind];
    const same = this.shown.find((t) => t.text === text && t.kind === kind);
    if (same) {
      same.until = until;
      return same;
    }
    const toast = { id: this.nextId++, kind, text, until };
    this.shown.push(toast);
    this.trim();
    return toast;
  }

  dismiss(id) {
    const toast = this.shown.find((t) => t.id === id);
    if (toast) this.close(toast);
    return toast !== undefined;
  }

  expire(now) {
    const due = this.shown.filter((t) => t.until <= now);
    for (const toast of due) this.close(toast);
    return due.length;
  }

  nextExpiry() {
    return Math.min(Number.POSITIVE_INFINITY, ...this.shown.map((t) => t.until));
  }

  trim() {
    while (this.shown.length > MAX_SHOWN) {
      const oldest = this.shown.find((t) => t.kind !== "error");
      if (!oldest) return;
      this.close(oldest);
    }
  }

  close(toast) {
    this.shown = this.shown.filter((t) => t !== toast);
  }
}
