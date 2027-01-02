import assert from "node:assert/strict";
import { test } from "node:test";
import { type FetchFn, portFetch, serveFetches } from "./port-fetch.ts";

/** A fetch through a channel whose other end answers with `fetchFn`. */
function through(t: { after(f: () => void): void }, fetchFn: FetchFn): FetchFn {
  const { port1, port2 } = new MessageChannel();
  t.after(() => port1.close());
  serveFetches(port1, fetchFn);
  return portFetch(port2);
}

test("a file's bytes and its status come through", async (t) => {
  const asked: string[] = [];
  const fetchFn = through(t, async (url) => {
    asked.push(url);
    return new Response(Uint8Array.of(1, 2, 3));
  });
  const response = await fetchFn("https://recording.invalid/a");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), Uint8Array.of(1, 2, 3));
  assert.deepEqual(asked, ["https://recording.invalid/a"]);
});

test("a missing file is a 404, a fetch that failed fails", async (t) => {
  const missing = through(t, async () => new Response(null, { status: 404 }));
  assert.equal((await missing("a")).status, 404);
  const broken = through(t, async () => Promise.reject(new Error("no")));
  await assert.rejects(broken("a"), /a: no answer/);
});

test("a request that is given up ends at once", async (t) => {
  const fetchFn = through(t, () => new Promise(() => {}));
  const stop = new AbortController();
  const answer = fetchFn("a", { signal: stop.signal });
  stop.abort(new Error("stalled"));
  await assert.rejects(answer, /stalled/);
});
