import assert from "node:assert/strict";
import { test } from "node:test";
import { desyncNotice, desyncText } from "./desync-notice.mjs";

// A notice over fake toasts, with what it showed and tracked.
function notice(toasts = []) {
  const tracked = [];
  const told = desyncNotice(
    () => toasts && { show: (t) => toasts.push(t) },
    (name, fields) => tracked.push({ name, ...fields }),
  );
  return { told, toasts, tracked };
}

test("the warning names the game time the replay went out of sync", () => {
  assert.match(desyncText(30 * 252), /since 4:12/);
});

test("a desync is told once, as a warning and an event", () => {
  const n = notice();
  n.told(30 * 252);
  n.told(30 * 300);
  assert.deepEqual(n.toasts, [{ kind: "warning", text: desyncText(30 * 252) }]);
  assert.deepEqual(n.tracked, [{ name: "desync", position: 252 }]);
});

test("before the page has its toasts, the desync waits for the next report", () => {
  const n = notice(null);
  n.told(900);
  assert.deepEqual(n.tracked, []);
});
