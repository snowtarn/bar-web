import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { resolveUnder } from "./static-server.ts";
import { tempDir, tempTree, withServer } from "./testing.ts";
import { type Fetched, patient, type RawFetch, Upstream } from "./upstream.ts";

const KEPT = "public, max-age=31536000, immutable";
const DATA = "https://data.example/";

// A data host with these answers by path; the requests made of it are in `asked`.
function dataHost(answers: Record<string, Partial<Fetched> & { cacheControl?: string }>) {
  const asked: string[] = [];
  const fetch: RawFetch = async (url, encoding) => {
    const path = new URL(url).pathname;
    asked.push(`${path} ${encoding}`);
    const answer = answers[path];
    if (!answer) return { status: 404, headers: {}, body: Buffer.from("") };
    return {
      status: 200,
      headers: { "cache-control": answer.cacheControl ?? "no-cache", ...answer.headers },
      body: answer.body ?? Buffer.from(""),
    };
  };
  return { asked, fetch };
}

function upstream(host: ReturnType<typeof dataHost>) {
  const cache = tempDir({});
  return { cache, upstream: new Upstream(DATA, (p) => resolveUnder(cache, p), host.fetch) };
}

test("a file kept for good is stored once and served from the cache after", async () => {
  const host = dataHost({ "/content/a.gz": { cacheControl: KEPT, body: Buffer.from("A") } });
  const { cache, upstream: up } = upstream(host);
  assert.deepEqual(await up.answer("/content/a.gz"), {
    kind: "file",
    file: join(cache, "content/a.gz"),
  });
  await up.answer("/content/a.gz");
  assert.equal(readFileSync(join(cache, "content/a.gz"), "utf8"), "A");
  assert.deepEqual(host.asked, ["/content/a.gz identity"]);
});

test("a list that changes is passed on and never stored", async () => {
  const host = dataHost({
    "/replays/engine.json": {
      cacheControl: "public, max-age=60",
      body: Buffer.from("{}"),
      headers: { "content-type": "application/json", "set-cookie": ["x"] },
    },
  });
  const { cache, upstream: up } = upstream(host);
  const answer = await up.answer("/replays/engine.json");
  assert.equal(answer.kind, "answer");
  assert.deepEqual(answer.kind === "answer" && answer.headers, {
    "content-type": "application/json",
    "cache-control": "public, max-age=60",
  });
  assert.ok(!existsSync(join(cache, "replays/engine.json")));
});

test("a file stored compressed is asked for in its encoding", async () => {
  const host = dataHost({ "/r/start.bin.br": { cacheControl: KEPT } });
  await upstream(host).upstream.answer("/r/start.bin.br", "br");
  assert.deepEqual(host.asked, ["/r/start.bin.br br"]);
});

test("a server standing in for a data host serves its own files first, then the host's", async () => {
  const host = dataHost({
    "/content/a.gz": { cacheControl: KEPT, body: Buffer.from("A") },
    "/engine/e/x.js": { cacheControl: KEPT, body: Buffer.from("remote") },
  });
  const root = tempTree({ "engine/e/x.js": "local" });
  await withServer(
    root,
    async (base) => {
      assert.equal(await (await fetch(`${base}/engine/e/x.js`)).text(), "local");
      const content = await fetch(`${base}/content/a.gz`, {
        headers: { origin: "http://site.example" },
      });
      assert.equal(await content.text(), "A");
      assert.equal(content.headers.get("access-control-allow-origin"), "http://site.example");
      assert.equal((await fetch(`${base}/gone.json`)).status, 404);
    },
    { isolation: false, cors: ["http://site.example"], upstream: upstream(host).upstream },
  );
});

test("a request without an answer is made again, a few times", async () => {
  let asked = 0;
  const line = (fails: number) => async () => {
    if (asked++ < fails) throw new Error("no answer");
    return { status: 200, headers: {}, body: Buffer.from("x") };
  };
  assert.equal((await patient(line(3), 0)("http://a.example/", "identity")).status, 200);
  asked = 0;
  await assert.rejects(patient(line(9), 0)("http://a.example/", "identity"), /no answer/);
  assert.equal(asked, 4);
});
