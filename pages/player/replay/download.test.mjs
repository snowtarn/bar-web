import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { downloadFile, LoadError } from "./download.mjs";
import { isStorageFull } from "./storage-full.mjs";

const LIMITS = { stallMs: 80, attempts: 3, backoffMs: 1 };
const sleepNothing = async () => {};

// The watchdog's timer for the tests: its silences end only when a test says so (stall), so a
// slow machine never turns a reply into a stall.
const pending = new Map();
let timerIds = 0;
const timer = {
  set: (fn) => {
    pending.set(++timerIds, fn);
    return timerIds;
  },
  clear: (id) => pending.delete(id),
};
// Ends the silence being timed now, once what is under way has run.
const stall = () =>
  setImmediate(() => {
    const due = [...pending.values()];
    pending.clear();
    for (const fn of due) fn();
  });
const hits = {};
let server;
let base;

// Each path says how its requests go; `hits` counts them so a path can answer differently later.
const routes = {
  "/ok": (res) => res.end("hello"),
  "/silent-once": (res, n) => (n === 1 ? stall() : res.end("hello")), // accepts, never answers
  "/silent": () => stall(), // accepts, never answers
  "/half-once": (res, n) => {
    res.writeHead(200, { "content-length": "5" });
    res.write("he");
    if (n > 1) res.end("llo"); // the first response goes quiet after 2 bytes
  },
  "/reset-once": (res, n) => {
    res.writeHead(200, { "content-length": "5" });
    res.write("he");
    if (n === 1)
      setTimeout(() => res.socket.destroy(), 10); // the connection drops mid-body
    else res.end("llo");
  },
  "/missing": (res) => {
    res.writeHead(404).end();
  },
  "/large": (res) => res.end("x".repeat(100_000)), // no declared size of its own
  "/broken-once": (res, n) => {
    if (n === 1) res.writeHead(503).end();
    else res.end("hello");
  },
};

before(async () => {
  server = createServer((req, res) => {
    hits[req.url] = (hits[req.url] ?? 0) + 1;
    routes[req.url](res, hits[req.url]);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

// A store in memory: what it holds per path, and how verification answers.
function memoryStore({ verify = () => null } = {}) {
  const files = {};
  return {
    files,
    open(entry) {
      const chunks = [];
      files[entry.path] = chunks;
      let size = 0;
      return {
        write: (chunk) => {
          chunks.push(chunk);
          size += chunk.length;
        },
        finish: () => size,
        close: () => {},
      };
    },
    verify: async (entry, bytes) => verify(entry, bytes),
  };
}

const text = (chunks) => Buffer.concat(chunks).toString();
const entryAt = (path) => ({ path: `p${path}`, url: base + path });
const options = { limits: LIMITS, sleep: sleepNothing, timer };

test("a file downloads and its bytes are counted", async () => {
  const store = memoryStore();
  let counted = 0;
  const bytes = await downloadFile(entryAt("/ok"), store, {
    ...options,
    onBytes: (n) => (counted += n),
  });
  assert.equal(bytes, 5);
  assert.equal(counted, 5);
  assert.equal(text(store.files["p/ok"]), "hello");
});

test("an entry's priority goes with its request", async () => {
  const asked = [];
  const fetchFn = (url, init) => {
    asked.push(init.priority);
    return fetch(url, init);
  };
  await downloadFile({ ...entryAt("/ok"), priority: "low" }, memoryStore(), {
    ...options,
    fetchFn,
  });
  await downloadFile(entryAt("/ok"), memoryStore(), { ...options, fetchFn });
  assert.deepEqual(asked, ["low", undefined]);
});

test("a request that is never answered is abandoned and retried", async () => {
  const store = memoryStore();
  const retries = [];
  await downloadFile(entryAt("/silent-once"), store, {
    ...options,
    onRetry: (r) => retries.push(r),
  });
  assert.equal(hits["/silent-once"], 2);
  assert.equal(retries.length, 1);
  assert.match(retries[0].error.message, /no bytes for 0.08 s/);
  assert.equal(retries[0].error.step, "waiting for the response");
  assert.equal(text(store.files["p/silent-once"]), "hello");
});

test("a response that goes quiet half-way is retried and the file starts again", async () => {
  const store = memoryStore();
  let quiet = false; // the first response's silence, once its first bytes are in
  const onBytes = () => {
    if (quiet) return;
    quiet = true;
    stall();
  };
  await downloadFile(entryAt("/half-once"), store, { ...options, onBytes });
  assert.equal(text(store.files["p/half-once"]), "hello");
});

test("a connection that drops mid-body is retried", async () => {
  const store = memoryStore();
  await downloadFile(entryAt("/reset-once"), store, options);
  assert.equal(hits["/reset-once"], 2);
  assert.equal(text(store.files["p/reset-once"]), "hello");
});

test("a file that never answers fails with its name, the step and the attempts", async () => {
  await assert.rejects(downloadFile(entryAt("/silent"), memoryStore(), options), (error) => {
    assert.ok(error instanceof LoadError);
    assert.equal(error.file, "p/silent");
    assert.equal(error.step, "waiting for the response");
    assert.equal(error.attempts, 3);
    assert.match(error.message, /^p\/silent: no bytes for 0.08 s .*3 attempts/);
    return true;
  });
  assert.equal(hits["/silent"], 3);
});

test("an HTTP error that cannot get better is not retried", async () => {
  await assert.rejects(downloadFile(entryAt("/missing"), memoryStore(), options), /HTTP 404/);
  assert.equal(hits["/missing"], 1);
});

test("a server error is retried", async () => {
  await downloadFile(entryAt("/broken-once"), memoryStore(), options);
  assert.equal(hits["/broken-once"], 2);
});

test("a file that fails verification is downloaded again, and reported when it keeps failing", async () => {
  const answers = ["wrong size", null];
  const store = memoryStore({ verify: () => answers.shift() });
  await downloadFile(entryAt("/ok"), store, options);
  assert.equal(answers.length, 0);
  const failing = memoryStore({ verify: () => "wrong hash" });
  await assert.rejects(
    downloadFile(entryAt("/ok"), failing, options),
    /p\/ok: wrong hash \(verifying; 3 attempts\)/,
  );
});

test("the pause between attempts doubles", async () => {
  const pauses = [];
  const sleep = async (ms) => pauses.push(ms);
  await assert.rejects(
    downloadFile(entryAt("/ok"), memoryStore({ verify: () => "bad" }), {
      limits: { ...LIMITS, attempts: 4, backoffMs: 10 },
      sleep,
    }),
  );
  assert.deepEqual(pauses, [10, 20, 40]);
});

test("a file that sends more than its declared size is cut off and not retried", async () => {
  const store = memoryStore();
  await assert.rejects(
    downloadFile({ ...entryAt("/ok"), size: 3 }, store, options),
    /p\/ok: more than 3 bytes \(reading the response; 1 attempt\)/,
  );
  assert.equal(text(store.files["p/ok"]), "");
});

test("a file without a declared size stops at the limit", async () => {
  const limits = { ...LIMITS, maxBytes: 50_000 };
  await assert.rejects(
    downloadFile(entryAt("/large"), memoryStore(), { ...options, limits }),
    /more than 50000 bytes/,
  );
});

test("a download the storage has no room for is not tried again", async () => {
  let opened = 0;
  const full = {
    open: async () => {
      opened++;
      throw new DOMException("no space", "QuotaExceededError");
    },
  };
  await assert.rejects(downloadFile(entryAt("/ok"), full, options), isStorageFull);
  assert.equal(opened, 1);
});
