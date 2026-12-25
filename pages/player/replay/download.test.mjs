import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answer,
  fakeClock,
  fakeServer,
  fakeStore,
  LOST,
  SILENT,
} from "../../../tests/fixtures/player/fake-line.mjs";
import { downloadFile } from "./download.mjs";
import { createLine } from "./line.mjs";
import { LoadError } from "./load-error.mjs";
import { isStorageFull } from "./storage-full.mjs";

const FILE = { path: "p/file", url: "https://data/file" };
const TAG = '"one"';
// An answer of a file of 10 bytes, "helloworld", as it is stored.
const whole = (text, end) => answer(text, { headers: { "content-length": "10", etag: TAG }, end });
const rest = (text, range, { etag = TAG, ...headers } = {}) =>
  answer(text, { status: 206, headers: { "content-range": range, etag, ...headers } });

// Downloads FILE from the scripted answers. The pauses pass at once, and are kept.
async function download(answers, { store = fakeStore(), entry = FILE, ...options } = {}) {
  const { asked, fetchFn } = fakeServer(...answers);
  const pauses = [];
  let bytes = 0;
  const outcome = await downloadFile(entry, store, {
    fetchFn,
    sleep: async (ms) => pauses.push(ms),
    onBytes: (n) => (bytes += n),
    ...options,
  }).catch((error) => error);
  return { outcome, asked, pauses, bytes, text: store.text?.() };
}

test("a file downloads and its bytes are counted", async () => {
  const { outcome, text, bytes } = await download([whole("helloworld")]);
  assert.deepEqual([outcome, text, bytes], [10, "helloworld", 10]);
});

test("an entry's priority goes with its request", async () => {
  const asked = [];
  const fetchFn = async (_url, init) => {
    asked.push(init.priority);
    return whole("helloworld");
  };
  await downloadFile({ ...FILE, priority: "low" }, fakeStore(), { fetchFn });
  await downloadFile(FILE, fakeStore(), { fetchFn });
  assert.deepEqual(asked, ["low", undefined]);
});

test("a file whose answer broke off goes on where it stopped", async () => {
  const answers = [whole("hello", "break"), rest("world", "bytes 5-9/10")];
  const { outcome, asked, text, bytes } = await download(answers);
  assert.deepEqual(asked, [null, "bytes=5-"]);
  assert.deepEqual([outcome, text, bytes], [10, "helloworld", 10]);
});

test("a server that sends the whole file instead of the rest starts it anew", async () => {
  const { text, bytes } = await download([whole("hello", "break"), whole("helloworld")]);
  assert.deepEqual([text, bytes], ["helloworld", 10]);
});

for (const [what, other] of [
  ["another tag", rest("WORLD", "bytes 5-9/10", { etag: '"two"' })],
  ["another size", rest("WORLD", "bytes 5-9/11")],
  ["another place", rest("WORLD", "bytes 4-9/10")],
  ["an encoding", rest("WORLD", "bytes 5-9/10", { "content-encoding": "br" })],
])
  test(`a rest with ${what} is not taken`, async () => {
    const answers = [whole("hello", "break"), other, whole("helloworld")];
    const { asked, text } = await download(answers);
    assert.deepEqual(asked, [null, "bytes=5-", null]);
    assert.equal(text, "helloworld");
  });

for (const [what, headers] of [
  ["sent encoded", { "content-length": "10", etag: TAG, "content-encoding": "br" }],
  ["compressed on the way", { etag: 'W/"one"' }],
])
  test(`a file ${what} is never asked for in part`, async () => {
    const answers = [answer("hello", { headers, end: "break" }), whole("helloworld")];
    const { asked, text } = await download(answers);
    assert.deepEqual(asked, [null, null]);
    assert.equal(text, "helloworld");
  });

test("a file put together that fails its check is downloaded whole", async () => {
  const store = fakeStore((text) => (text === "helloworld" ? null : "wrong hash"));
  const answers = [whole("hello", "break"), rest("WORLD", "bytes 5-9/10"), whole("helloworld")];
  const { asked, text } = await download(answers, { store });
  assert.deepEqual(asked, [null, "bytes=5-", null]);
  assert.equal(text, "helloworld");
});

test("a lost connection is waited out, however long, with pauses of at most 5 s", async () => {
  const answers = [whole("hello", "break"), ...Array(50).fill(LOST), rest("world", "bytes 5-9/10")];
  const { outcome, pauses } = await download(answers);
  assert.equal(outcome, 10);
  assert.deepEqual(pauses.slice(0, 5), [1000, 2000, 4000, 5000, 5000]);
});

test("a silent line gives its request up, and the file goes on", async () => {
  const clock = fakeClock();
  const line = createLine({ timer: clock.timer });
  const done = download([whole("hello", "hang"), SILENT, rest("world", "bytes 5-9/10")], { line });
  await clock.pass(40_000);
  const { outcome, asked } = await done;
  assert.equal(outcome, 10);
  assert.deepEqual(asked, [null, "bytes=5-", "bytes=5-"]);
});

test("a file refused while others come fails after its attempts", async () => {
  const line = createLine();
  const { fetchFn } = fakeServer();
  const besides = (...request) => {
    line.heard(); // another file's bytes
    return fetchFn(...request);
  };
  const { outcome } = await download([], { line, fetchFn: besides });
  assert.ok(outcome instanceof LoadError);
  assert.equal(outcome.reason, "network");
  assert.match(
    outcome.message,
    /^p\/file: Failed to fetch \(waiting for the response; 4 attempts\)/,
  );
});

test("an answer cut short at the same place each time fails after its attempts", async () => {
  const cut = () => answer("hello", { end: "break" });
  const { outcome } = await download([cut(), cut(), cut(), cut(), cut(), cut()]);
  assert.equal(outcome.attempts, 5); // the first got further than none
});

test("a missing file fails at once, by name", async () => {
  const { outcome, asked } = await download([answer("", { status: 404 })]);
  assert.equal(asked.length, 1);
  assert.deepEqual([outcome.file, outcome.reason], ["p/file", "missing"]);
  assert.match(outcome.message, /HTTP 404 \(waiting for the response; 1 attempt\)/);
});

test("a server's error is asked again, and told when it stays", async () => {
  const busy = () => answer("", { status: 503 });
  assert.equal((await download([busy(), whole("helloworld")])).outcome, 10);
  const { outcome } = await download([busy(), busy(), busy(), busy()]);
  assert.deepEqual([outcome.reason, outcome.attempts], ["server", 4]);
});

test("a file that keeps failing its check is never accepted", async () => {
  const store = fakeStore(() => "wrong hash");
  const { outcome } = await download(
    Array(9)
      .fill(0)
      .map(() => whole("helloworld")),
    { store },
  );
  assert.equal(outcome.reason, "content");
  assert.match(outcome.message, /p\/file: wrong hash \(verifying; 4 attempts\)/);
});

test("a file that sends more than its declared size is cut off and not asked again", async () => {
  const entry = { ...FILE, size: 3 };
  const { outcome, text } = await download([whole("helloworld")], { entry });
  assert.match(outcome.message, /more than 3 bytes \(reading the response; 1 attempt\)/);
  assert.equal(text, "");
});

test("a file without a declared size stops at the limit, its parts together", async () => {
  const answers = [whole("hello", "break"), rest("world", "bytes 5-9/10")];
  const { outcome } = await download(answers, { limits: { maxBytes: 8 } });
  assert.match(outcome.message, /more than 8 bytes/);
});

test("a download the storage has no room for is not tried again", async () => {
  const open = async () => {
    throw new DOMException("no space", "QuotaExceededError");
  };
  const { outcome, asked } = await download([whole("helloworld")], { store: { open } });
  assert.ok(isStorageFull(outcome));
  assert.equal(outcome.reason, "storage");
  assert.equal(asked.length, 1);
});
