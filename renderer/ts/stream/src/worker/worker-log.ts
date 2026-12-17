// The worker's own errors and console warnings, sent to the page: the page
// cannot see an uncaught exception inside the worker, and its debug log should.
import type { WorkerLog } from "./protocol.ts";

// The fields of an ErrorEvent and of a PromiseRejectionEvent that are read.
interface ScopeEvent {
  message?: string;
  error?: unknown;
  reason?: unknown;
}
type Listener = (event: ScopeEvent) => void;

// The parts of a worker's global scope this uses.
export interface LogScope {
  addEventListener(type: "error" | "unhandledrejection", listener: Listener): void;
  console: Pick<Console, "error" | "warn">;
}

function describe(value: unknown): { text: string; stack?: string } {
  if (value instanceof Error) return { text: value.message, stack: value.stack };
  return { text: String(value) };
}

export function reportWorkerLogs(scope: LogScope, report: (log: WorkerLog) => void): void {
  scope.addEventListener("error", (e) =>
    report({ level: "error", ...describe(e.error ?? e.message) }),
  );
  scope.addEventListener("unhandledrejection", (e) =>
    report({ level: "error", ...describe(e.reason) }),
  );
  for (const level of ["error", "warn"] as const) {
    const original = scope.console[level].bind(scope.console);
    scope.console[level] = (...args: unknown[]) => {
      report({ level, text: args.map((a) => describe(a).text).join(" ") });
      original(...args);
    };
  }
}
