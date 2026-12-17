import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MAX_BODY_BYTES, readLogs } from "./events-stand-in.ts";
import { withServer } from "./testing.ts";

const SESSION = "0123456789abcdef";
const string = (stringValue: string) => ({ stringValue });

// An OTLP logs request as the pages send it, with `records` and the session `session`.
function logs(
  records: object[] = [
    {
      eventName: "open",
      timeUnixNano: "5000000",
      attributes: [{ key: "length", value: { intValue: "60" } }],
    },
  ],
  session = SESSION,
) {
  const attributes = [
    { key: "service.name", value: string("bar-web") },
    { key: "session.id", value: string(session) },
    { key: "bar.page", value: string("watch") },
  ];
  return { resourceLogs: [{ resource: { attributes }, scopeLogs: [{ logRecords: records }] }] };
}

const BATCH = {
  session: SESSION,
  context: { page: "watch" },
  events: [{ name: "open", t: 5, length: 60 }],
};

test("a logs request is read as its session, context and named events", () => {
  assert.deepEqual(readLogs(logs()), BATCH);
  assert.equal(readLogs(null), "not one resource's logs");
  assert.equal(readLogs(logs(undefined, "Player")), "no session");
  assert.equal(readLogs(logs([])), "no events");
  assert.equal(readLogs(logs([{}])), "an event without a name");
});

test("a name or field key the endpoint drops refuses the batch", () => {
  const progress = (key: string) => ({
    eventName: "skirmish_progress",
    attributes: [{ key, value: { intValue: "3328" } }],
  });
  assert.equal(readLogs(logs([progress("memoryMb")])), "a field key the endpoint drops");
  assert.equal(readLogs(logs([progress("t")])), "a field key the endpoint drops");
  assert.equal(readLogs(logs([{ eventName: "Open" }])), "an event name the endpoint drops");
  assert.equal(typeof readLogs(logs([progress("memory_mb")])), "object");
});

// A dev server with the stand-in writing to a file in a fresh folder.
async function withStandIn(run: (url: string, file: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "events-"));
  const file = join(dir, "events.jsonl");
  try {
    await withServer(dir, (base) => run(`${base}/events`, file), {
      isolation: false,
      events: file,
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const post = (url: string, body: string) => fetch(url, { method: "POST", body });

test("the stand-in appends each batch it takes as a line", async () => {
  await withStandIn(async (url, file) => {
    assert.equal((await post(url, JSON.stringify(logs()))).status, 200);
    assert.equal((await post(url, JSON.stringify(logs()))).status, 200);
    const lines = readFileSync(file, "utf8").trim().split("\n");
    assert.deepEqual(
      lines.map((l) => JSON.parse(l)),
      [BATCH, BATCH],
    );
  });
});

test("the stand-in refuses what is not a batch, too large, or not a post", async () => {
  await withStandIn(async (url) => {
    assert.equal((await post(url, "{")).status, 400);
    assert.equal((await post(url, "x".repeat(MAX_BODY_BYTES + 1))).status, 413);
    assert.equal((await fetch(url)).status, 405);
  });
});
