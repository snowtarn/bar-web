import assert from "node:assert/strict";
import { test } from "node:test";
import { decoded } from "./fake-page.mjs";
import { MAX_BATCH_EVENTS, Outbox } from "./outbox.mjs";

const CONTEXT = { page: "watch" };
const AT = 1_800_000_000_000;
const bodies = (outbox, maxBytes) =>
  outbox
    .take("s1", CONTEXT, { maxBytes })
    .map(({ body }) => ({ size: body.length, ...decoded(JSON.parse(body)) }));

test("waiting events go as one batch with the session and context", () => {
  const outbox = new Outbox();
  outbox.push({ name: "open", length: 10 }, AT);
  const [batch] = bodies(outbox);
  assert.equal(batch.session, "s1");
  assert.deepEqual(batch.context, { page: "watch", seq: 0 });
  assert.deepEqual(batch.events, [{ name: "open", length: 10 }]);
  assert.equal(outbox.length, 0);
  assert.deepEqual(bodies(outbox), []);
});

test("a record has the event's name, its time in nanoseconds and its severity", () => {
  const outbox = new Outbox();
  outbox.push({ name: "error", kind: "load", message: "x" }, AT);
  const [{ body }] = outbox.take("s1", CONTEXT);
  const record = JSON.parse(body).resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.equal(record.eventName, "error");
  assert.equal(record.timeUnixNano, `${AT}000000`);
  assert.equal(record.severityNumber, 17);
  assert.deepEqual(record.attributes[0], { key: "kind", value: { stringValue: "load" } });
});

test("batches stay under the size and the count", () => {
  const outbox = new Outbox();
  for (let i = 0; i < 120; i++) outbox.push({ name: "seek", position: i, ms: 10 }, AT);
  const all = bodies(outbox, 2000);
  assert.ok(all.every((b) => b.size <= 2000));
  const sizes = all.map((b) => b.events.length);
  assert.equal(
    sizes.reduce((a, b) => a + b),
    120,
  );
  assert.ok(Math.max(...sizes) <= MAX_BATCH_EVENTS);
});

test("when full, the oldest go and the next batch says how many", () => {
  const outbox = new Outbox({ maxEvents: 2 });
  for (const position of [1, 2, 3]) outbox.push({ name: "seek", position }, AT);
  const [{ body }] = outbox.take("s1", CONTEXT);
  const { attributes } = JSON.parse(body).resourceLogs[0].resource;
  assert.deepEqual(attributes.find((a) => a.key === "bar.dropped").value, { intValue: "1" });
  assert.deepEqual(
    decoded(JSON.parse(body)).events.map((e) => e.position),
    [2, 3],
  );
});

test("an event larger than a batch is dropped and counted", () => {
  const outbox = new Outbox();
  outbox.push({ name: "error", message: "x".repeat(500) }, AT);
  outbox.push({ name: "open" }, AT);
  const [batch] = bodies(outbox, 900);
  assert.deepEqual(batch.events, [{ name: "open" }]);
  assert.equal(batch.context.dropped, 1);
});

test("batches are numbered from 0 in the page load; a refused one gets no number", () => {
  const outbox = new Outbox();
  const numbers = (admit) => {
    outbox.push({ name: "open" }, AT);
    return outbox.take("s1", CONTEXT, { admit }).map((b) => decoded(JSON.parse(b.body)).context);
  };
  assert.deepEqual(
    numbers(() => true),
    [{ page: "watch", seq: 0 }],
  );
  assert.deepEqual(
    numbers(() => false),
    [],
  );
  assert.deepEqual(
    numbers(() => true),
    [{ page: "watch", seq: 1, dropped: 1 }],
  );
});
