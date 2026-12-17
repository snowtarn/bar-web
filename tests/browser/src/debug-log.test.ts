import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type DebugLimits, jsonLines, LOGS_FOLDER, validSessionId } from "./debug-log.ts";
import { tempDir, withServer } from "./testing.ts";

const SESSION = "abcd1234ef56";

interface Site {
  base: string;
  root: string;
}

async function withDebugServer(
  fn: (site: Site) => Promise<void>,
  limits?: Partial<DebugLimits>,
  debug = true,
) {
  const root = tempDir({ "index.html": "page" });
  const full = { bodyBytes: 4096, sessionBytes: 1 << 20, totalBytes: 1 << 20, ...limits };
  await withServer(root, (base) => fn({ base, root }), {
    debug: debug ? { limits: full } : undefined,
  });
}

function post(base: string, body: string, session = SESSION, type = "text/plain") {
  return fetch(`${base}/debug/log?s=${encodeURIComponent(session)}`, {
    method: "POST",
    headers: { "content-type": type },
    body,
  });
}

function lines(root: string): Record<string, unknown>[] {
  const folder = join(root, LOGS_FOLDER);
  return readdirSync(folder).flatMap((name) =>
    readFileSync(join(folder, name), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  );
}

test("a posted line is appended with the session, the time and the address", async () => {
  await withDebugServer(async ({ base, root }) => {
    assert.equal((await post(base, '{"kind":"error","message":"boom"}\n')).status, 204);
    const [line] = lines(root);
    assert.equal(line?.session, SESSION);
    assert.deepEqual(line?.entry, { kind: "error", message: "boom" });
    assert.match(String(line?.received), /^\d{4}-\d\d-\d\dT/);
    assert.match(String(line?.from), /127\.0\.0\.1/);
  });
});

test("the file is named with the date and the session, and later posts join it", async () => {
  await withDebugServer(async ({ base, root }) => {
    await post(base, '{"a":1}\n');
    await post(base, '{"a":2}\n{"a":3}\n');
    const names = readdirSync(join(root, LOGS_FOLDER));
    assert.equal(names.length, 1);
    assert.match(names[0] ?? "", new RegExp(`^\\d{4}-\\d\\d-\\d\\d-${SESSION}\\.jsonl$`));
    assert.equal(lines(root).length, 3);
  });
});

test("a session id that is not a plain token is refused and writes nothing", async () => {
  await withDebugServer(async ({ base, root }) => {
    for (const bad of ["../../etc/passwd", "..%2f..%2fx", "a/b", "short", "UPPERCASE12", ""]) {
      const res = await fetch(`${base}/debug/log?s=${bad}`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: '{"a":1}\n',
      });
      assert.equal(res.status, 400, bad);
    }
    assert.equal(existsSync(join(root, LOGS_FOLDER)), false);
  });
});

test("a body over the cap is refused, whether it says its size or not", async () => {
  await withDebugServer(async ({ base, root }) => {
    const big = `{"x":"${"y".repeat(5000)}"}\n`;
    assert.equal((await post(base, big)).status, 413);
    const chunked = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    const res = await fetch(`${base}/debug/log?s=${SESSION}`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: chunked,
      duplex: "half",
    } as RequestInit);
    assert.equal(res.status, 413);
    assert.equal(existsSync(join(root, LOGS_FOLDER)), false);
  });
});

test("only JSON object lines are taken", async () => {
  await withDebugServer(async ({ base }) => {
    assert.equal((await post(base, "not json\n")).status, 400);
    assert.equal((await post(base, "[1,2]\n")).status, 400);
    assert.equal((await post(base, "")).status, 400);
    assert.equal((await post(base, '{"a":1}\n', SESSION, "text/html")).status, 415);
  });
});

test("other paths and methods under /debug/ are refused", async () => {
  await withDebugServer(async ({ base }) => {
    const other = await fetch(`${base}/debug/other`, { method: "POST", body: "{}" });
    assert.equal(other.status, 404);
    assert.equal((await fetch(`${base}/debug/log?s=${SESSION}`)).status, 404);
    assert.equal(
      (await fetch(`${base}/debug/log/extra?s=${SESSION}`, { method: "POST" })).status,
      404,
    );
  });
});

test("a session's file stops growing at the session cap, and the folder at the total cap", async () => {
  const line = '{"a":"0123456789"}\n';
  await withDebugServer(
    async ({ base }) => {
      assert.equal((await post(base, line)).status, 204);
      assert.equal((await post(base, line)).status, 413);
    },
    { sessionBytes: 200, totalBytes: 1 << 20 },
  );
  await withDebugServer(
    async ({ base }) => {
      assert.equal((await post(base, line, "aaaaaaaa1")).status, 204);
      assert.equal((await post(base, line, "bbbbbbbb2")).status, 413);
    },
    { sessionBytes: 1 << 20, totalBytes: 200 },
  );
});

test("the logs folder is not served, and the config says debugging is on", async () => {
  await withDebugServer(async ({ base }) => {
    await post(base, '{"a":1}\n');
    assert.equal((await fetch(`${base}/${LOGS_FOLDER}/`)).status, 404);
    const config = await (await fetch(`${base}/debug/config.json`)).json();
    assert.equal(config.enabled, true);
  });
});

test("without the debug setting there is no endpoint and nothing is written", async () => {
  await withDebugServer(
    async ({ base, root }) => {
      assert.equal((await post(base, '{"a":1}\n')).status, 404);
      assert.equal((await fetch(`${base}/debug/config.json`)).status, 404);
      assert.equal(existsSync(join(root, LOGS_FOLDER)), false);
    },
    {},
    false,
  );
});

test("session ids and JSON lines are checked strictly", () => {
  assert.equal(validSessionId("abcd1234"), true);
  assert.equal(validSessionId("../abcd1234"), false);
  assert.equal(validSessionId(null), false);
  assert.deepEqual(jsonLines('{"a":1}\n\n{"b":2}\n'), ['{"a":1}', '{"b":2}']);
  assert.equal(jsonLines('{"a":1}\nnope'), null);
});
