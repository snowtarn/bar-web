import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { checkBody, createPassThrough, md5, upstreamOf } from "./pass-through.ts";
import { tempDir, withServer } from "./testing.ts";

const RAPID = "https://repos-cdn.beyondallreason.dev";
const NONE = new URLSearchParams();
const POOL_CONTENT = Buffer.from("return {}\n");
const POOL_MD5 = md5(POOL_CONTENT);
const POOL_PATH = `pool/${POOL_MD5.slice(0, 2)}/${POOL_MD5.slice(2)}.gz`;

test("rapid files come from BAR's rapid CDN, the game's from its repository", () => {
  assert.equal(
    upstreamOf("rapid/repos-cdn.beyondallreason.dev/byar/versions.gz", NONE)?.url,
    `${RAPID}/byar/versions.gz`,
  );
  assert.equal(
    upstreamOf(`packages/${"a".repeat(32)}.sdp`, NONE)?.url,
    `${RAPID}/byar/packages/${"a".repeat(32)}.sdp`,
  );
  assert.deepEqual(upstreamOf(POOL_PATH, NONE), {
    url: `${RAPID}/byar/${POOL_PATH}`,
    gunzippedMd5: POOL_MD5,
  });
});

test("replays come from the replay bucket, maps by name from the file finder", () => {
  assert.equal(
    upstreamOf("demos/a b.sdfz", NONE)?.url,
    "https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos/a%20b.sdfz",
  );
  assert.deepEqual(upstreamOf("maps/m_1.sd7", new URLSearchParams("springname=M 1")), {
    url: "https://files-cdn.beyondallreason.dev/find?category=map&springname=M%201",
    mapName: "M 1",
    mapFile: "m_1.sd7",
  });
});

test("anything else, and a map without its name, is not passed through", () => {
  assert.equal(upstreamOf("maps/m_1.sd7", NONE), undefined);
  assert.equal(upstreamOf("index.html", NONE), undefined);
  assert.equal(upstreamOf("pool/zz/x.gz", NONE), undefined);
});

test("a pool file must match its hash once unpacked", () => {
  checkBody(gzipSync(POOL_CONTENT), { url: "", gunzippedMd5: POOL_MD5 });
  assert.throws(() => checkBody(gzipSync("other"), { url: "", gunzippedMd5: POOL_MD5 }), /hash/);
});

// A fake upstream: url -> body. Records the requests and how many overlapped.
function fakeUpstream(bodies: Record<string, Buffer | string>) {
  const seen: string[] = [];
  let inFlight = 0;
  let most = 0;
  const fetchFn = async (url: string | URL | Request) => {
    seen.push(String(url));
    most = Math.max(most, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    const body = bodies[String(url)];
    return body === undefined
      ? new Response("", { status: 404 })
      : new Response(new Uint8Array(Buffer.from(body)));
  };
  return { fetch: fetchFn as typeof fetch, seen, most: () => most };
}

function passThrough(upstream: ReturnType<typeof fakeUpstream>) {
  return createPassThrough("/content/", { pauseMs: 0, fetch: upstream.fetch, log: () => {} });
}

test("a missing file is fetched once, stored, and then served locally", async () => {
  const root = tempDir();
  const upstream = fakeUpstream({ [`${RAPID}/byar/${POOL_PATH}`]: gzipSync(POOL_CONTENT) });
  const through = passThrough(upstream);
  const file = join(root, POOL_PATH);
  await Promise.all([
    through.prepare(`/content/${POOL_PATH}`, NONE, file),
    through.prepare(`/content/${POOL_PATH}`, NONE, file),
  ]);
  await through.prepare(`/content/${POOL_PATH}`, NONE, file);
  assert.equal(upstream.seen.length, 1);
  assert.ok(existsSync(file));
  assert.deepEqual(through.stats(), { requests: 1, bytes: gzipSync(POOL_CONTENT).length });
});

test("upstream requests go one at a time", async () => {
  const root = tempDir();
  const names = ["a.sdfz", "b.sdfz", "c.sdfz"];
  const bodies = Object.fromEntries(names.map((n) => [upstreamOf(`demos/${n}`, NONE)?.url, n]));
  const upstream = fakeUpstream(bodies as Record<string, string>);
  const through = passThrough(upstream);
  await Promise.all(names.map((n) => through.prepare(`/content/demos/${n}`, NONE, join(root, n))));
  assert.equal(upstream.seen.length, 3);
  assert.equal(upstream.most(), 1);
});

test("a map is found by name, downloaded from its mirror and checked", async () => {
  const root = tempDir();
  const find = "https://files-cdn.beyondallreason.dev/find?category=map&springname=M%201";
  const mirror = "https://files-cdn.beyondallreason.dev/file/x/m_1.sd7";
  const answer = [{ filename: "m_1.sd7", md5: md5(Buffer.from("MAP")), mirrors: [mirror] }];
  const upstream = fakeUpstream({ [find]: JSON.stringify(answer), [mirror]: "MAP" });
  const file = join(root, "maps/m_1.sd7");
  await passThrough(upstream).prepare(
    "/content/maps/m_1.sd7",
    new URLSearchParams("springname=M 1"),
    file,
  );
  assert.deepEqual(upstream.seen, [find, mirror]);
  assert.equal(readFileSync(file, "utf8"), "MAP");
});

test("the server answers 502 and stores nothing when the upstream body is wrong", async () => {
  const root = tempDir();
  const upstream = fakeUpstream({ [`${RAPID}/byar/${POOL_PATH}`]: gzipSync("not it") });
  const serve = async (base: string) => {
    const response = await fetch(`${base}/content/${POOL_PATH}`);
    assert.equal(response.status, 502);
    assert.ok(!existsSync(join(root, POOL_PATH)));
  };
  await withServer(root, serve, {}, passThrough(upstream));
});

test("the server serves a passed-through file like a local one", async () => {
  const root = tempDir();
  const url = upstreamOf("demos/r.sdfz", NONE)?.url as string;
  const serve = async (base: string) => {
    const response = await fetch(`${base}/content/demos/r.sdfz`);
    assert.equal(await response.text(), "REPLAY");
  };
  await withServer(root, serve, {}, passThrough(fakeUpstream({ [url]: "REPLAY" })));
});
