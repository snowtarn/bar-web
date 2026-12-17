// Uncaught exceptions and unhandled rejections. Small on its own: the page loads it
// at once, and the rest of debug mode only if debugging turns out to be on.

const MAX_TEXT = 1000;

export const cut = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}...` : text);

function reasonOf(reason) {
  return reason instanceof Error
    ? { message: reason.message, stack: reason.stack }
    : { message: cut(String(reason)) };
}

// An error event without its Error (a script of another origin, an old browser).
function thrownAt(e) {
  const at = e.filename ? `    at ${e.filename}:${e.lineno ?? 0}:${e.colno ?? 0}` : "";
  return { message: e.message ?? "error", stack: at };
}

// A rejection the browser makes of its own and the page cannot catch: a view transition between
// pages (room.css @view-transition) cut short, as when the next page does not take part.
export function benignRejection(reason) {
  return /^Transition was (aborted|skipped)\b/.test(String(reason?.message ?? ""));
}

// Also files that failed to load. `log(entry, thrown)` gets what was thrown when there is one.
export function watchErrors(target, log) {
  const onError = (e) => {
    if (e.target && e.target !== target)
      return log({
        kind: "resource-error",
        tag: e.target.tagName,
        url: e.target.src ?? e.target.href,
      });
    log(
      {
        kind: "error",
        message: e.message,
        source: e.filename,
        line: e.lineno,
        column: e.colno,
        stack: e.error?.stack,
      },
      e.error ?? thrownAt(e),
    );
  };
  const onRejection = (e) => {
    if (!benignRejection(e.reason)) log({ kind: "rejection", ...reasonOf(e.reason) }, e.reason);
  };
  target.addEventListener("error", onError, true);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError, true);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
