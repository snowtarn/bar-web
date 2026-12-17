import assert from "node:assert/strict";
import { test } from "node:test";
import { ErrorReport } from "./error-report.mjs";

const ORIGIN = "https://site.example";

function report(context = { since: 5, state: "loading" }) {
  const events = [];
  const errors = new ErrorReport({
    emit: (e) => events.push(e),
    context: () => context,
    origin: ORIGIN,
  });
  return { errors, events };
}

test("an error carries its details and the page's state at the time", () => {
  const { errors, events } = report();
  errors.report("rejection", new TypeError("x is null"));
  const [event] = events;
  assert.equal(event.name, "error");
  assert.equal(event.kind, "rejection");
  assert.equal(event.class, "TypeError");
  assert.equal(event.message, "x is null");
  assert.deepEqual([event.since, event.state], [5, "loading"]);
  assert.equal(event.log, undefined);
});

test("a load failure carries the engine's last log lines", () => {
  const { errors, events } = report();
  errors.log = () => ["a", "b", `fatal at ${ORIGIN}/engine.js?x=1`];
  errors.report("load", new Error("engine stopped"));
  assert.equal(events[0].log, "a\nb\nfatal at /engine.js");
});

test("a repeat goes out as a count at the next flush", () => {
  const { errors, events } = report();
  errors.report("error", new Error("again"));
  errors.report("error", new Error("again"));
  errors.flushRepeats();
  assert.deepEqual(
    events.map((e) => [e.name, e.count]),
    [
      ["error", undefined],
      ["error_repeat", 1],
    ],
  );
});

test("a resource's element and path, without the page's origin and query", () => {
  const { errors, events } = report();
  errors.resource("IMG", `${ORIGIN}/maps/a.png?v=2`);
  errors.resource("SCRIPT", "https://other.example/s.js#x");
  assert.deepEqual(
    events.map((e) => [e.tag, e.path]),
    [
      ["img", "/maps/a.png"],
      ["script", "https://other.example/s.js"],
    ],
  );
});
