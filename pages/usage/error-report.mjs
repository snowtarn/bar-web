// The page's errors as "error" events within the spam safeguards (error-limit.mjs), with what
// the page was doing at the time.

import { errorDetail, logTail } from "./error-detail.mjs";
import { ErrorLimit } from "./error-limit.mjs";

const WITH_LOG = new Set(["load", "engine", "worker"]); // the kinds an engine's log may explain

export class ErrorReport {
  // emit(event); context() -> {since, ...}; origin: the page's own, taken out of addresses
  constructor({ emit, context, origin }) {
    this.emit = emit;
    this.context = context;
    this.origin = origin;
    this.limit = new ErrorLimit();
    this.log = () => [];
  }

  report(kind, thrown, extra = {}) {
    const detail = errorDetail(kind, thrown, this.origin);
    const context = this.context();
    if (!this.limit.admit(detail.sig, kind, context.since)) return;
    const log = WITH_LOG.has(kind) ? logTail(this.log(), this.origin) : undefined;
    this.emit({ name: "error", ...detail, ...context, ...extra, log });
  }

  resource(tag, url) {
    const path = url ? new URL(url, this.origin || undefined).pathname : "";
    const local = url && (!this.origin || url.startsWith(this.origin)) ? path : url;
    this.report(
      "resource",
      { message: `${tag} failed to load` },
      {
        tag: String(tag ?? "").toLowerCase(),
        path: String(local ?? "")
          .split(/[?#]/)[0]
          .slice(0, 120),
      },
    );
  }

  flushRepeats() {
    for (const event of this.limit.repeats()) this.emit(event);
  }
}
