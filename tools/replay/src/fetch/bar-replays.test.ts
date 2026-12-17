import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { backoff, HttpReplayService, isPlainFileName } from "./bar-replays.ts";

// A service whose answers come from `answers` in order; records the URLs asked and the pauses.
function service(answers: (Response | Error)[], maxFileBytes?: number) {
  const urls: string[] = [];
  const pauses: number[] = [];
  const fetchFn = async (url: string) => {
    urls.push(url);
    const next = answers.shift();
    if (!next) throw new Error("no more answers");
    if (next instanceof Error) throw next;
    return next;
  };
  const sleep = async (ms: number) => {
    pauses.push(ms);
  };
  const polite = { pauseMs: 1500, attempts: 3, backoffMs: 1000 };
  const s = new HttpReplayService("https://api", "https://demos", {
    fetchFn,
    sleep,
    polite,
    maxFileBytes,
  });
  return { s, urls, pauses };
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

test("the list asks once for the newest replays without bots that ended normally", async () => {
  const listed = { id: "a", Map: { fileName: "isle", scriptName: "Isle" } };
  const { s, urls, pauses } = service([json({ data: [listed] })]);
  assert.deepEqual(
    (await s.newest()).map((r) => r.id),
    ["a"],
  );
  assert.equal(urls[0], "https://api/replays?limit=250&page=1&hasBots=false&endedNormally=true");
  assert.deepEqual(pauses, [1500]);
});

test("an unknown replay is null", async () => {
  const { s } = service([json({}, 404)]);
  assert.equal(await s.details("x"), null);
});

test("a server error is retried after a growing pause", async () => {
  const details = { id: "x", fileName: "x.sdfz" };
  const { s, pauses } = service([json({}, 503), new Error("reset"), json(details)]);
  assert.equal((await s.details("x"))?.id, "x");
  assert.deepEqual(pauses, [1500, 1000, 1500, 2000, 1500]);
  assert.equal(s.requests, 3);
});

test("a refused request is not retried", async () => {
  const { s, urls } = service([json({}, 400)]);
  await assert.rejects(s.details("x"), /HTTP 400 \(1 attempts\)/);
  assert.equal(urls.length, 1);
});

test("the service gives up after its attempts", async () => {
  const { s, urls } = service([json({}, 500), json({}, 500), json({}, 500)]);
  await assert.rejects(s.newest(), /HTTP 500 \(3 attempts\)/);
  assert.equal(urls.length, 3);
});

test("a replay file is fetched by its encoded name and must be gzip", async () => {
  const good = new Uint8Array(gzipSync("demo"));
  const { s, urls } = service([new Response(good), new Response("<html>")]);
  assert.deepEqual(await s.file("a b.sdfz"), good);
  assert.equal(urls[0], "https://demos/a%20b.sdfz");
  await assert.rejects(s.file("c.sdfz"), /not a replay file/);
});

test("a replay file longer than the limit is refused, declared or sent", async () => {
  const long = new Uint8Array(gzipSync("x".repeat(10_000), { level: 0 }));
  const declared = new Response("", { headers: { "content-length": "10000" } });
  const { s } = service([declared, new Response(long)], 1000);
  await assert.rejects(s.file("a.sdfz"), /a.sdfz: more than 1000 bytes/);
  await assert.rejects(s.file("b.sdfz"), /b.sdfz: more than 1000 bytes/);
});

test("Retry-After wins over the doubling pause", () => {
  assert.equal(backoff(1, 1000, null), 1000);
  assert.equal(backoff(3, 1000, null), 4000);
  assert.equal(backoff(3, 1000, "120"), 120_000);
});

test("a plain file name has no folder, no leading dot, no .. and no control character", () => {
  assert.ok(isPlainFileName("2026-11-26_23-25-52-788_Iron Isle V1_2026.09.03.sdfz"));
  for (const name of ["../state/queue.sqlite", "a/b.sdfz", "a\\b", ".hidden", "a\nb", "", 7])
    assert.equal(isPlainFileName(name), false, String(name));
});

test("listed replays whose map file name is not plain are left out", async () => {
  const map = (fileName: string) => ({ fileName, scriptName: "m" });
  const { s } = service([
    json({
      data: [
        { id: "a", Map: map("isle") },
        { id: "b", Map: map("../x") },
      ],
    }),
  ]);
  assert.deepEqual(
    (await s.newest()).map((r) => r.id),
    ["a"],
  );
});

test("details whose file name is not plain are refused", async () => {
  const { s } = service([json({ id: "x", fileName: "../../etc/passwd" })]);
  await assert.rejects(s.details("x"), /is not plain/);
});
