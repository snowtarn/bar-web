import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkerLog } from "./protocol.ts";
import { type LogScope, reportWorkerLogs } from "./worker-log.ts";

// A scope that records what is listened for, and lets a test fire the events.
function fakeScope() {
  const listeners = new Map<string, (event: object) => void>();
  const calls: string[] = [];
  const scope = {
    addEventListener: (type: string, fn: (event: object) => void) => listeners.set(type, fn),
    console: { error: (...a: unknown[]) => calls.push(`error ${a}`), warn: () => {} },
  } as unknown as LogScope;
  const logs: WorkerLog[] = [];
  reportWorkerLogs(scope, (log) => logs.push(log));
  return { scope, listeners, logs, calls };
}

test("an uncaught error in the worker is reported with its stack", () => {
  const { listeners, logs } = fakeScope();
  const error = new Error("boom");
  listeners.get("error")?.({ message: "boom", error });
  assert.deepEqual(logs, [{ level: "error", text: "boom", stack: error.stack }]);
});

test("an unhandled rejection is reported", () => {
  const { listeners, logs } = fakeScope();
  listeners.get("unhandledrejection")?.({ reason: new Error("nope") });
  assert.equal(logs[0]?.text, "nope");
});

test("console.error and console.warn are reported and still reach the console", () => {
  const { scope, logs, calls } = fakeScope();
  scope.console.error("bad", 3);
  scope.console.warn("careful");
  assert.deepEqual(
    logs.map((l) => `${l.level}: ${l.text}`),
    ["error: bad 3", "warn: careful"],
  );
  assert.deepEqual(calls, ["error bad,3"]);
});
