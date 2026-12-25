import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { fileIndex, gameFileReader, limiter, serveGameFiles } from "./game-files.mjs";

const entry = (md5) => ({ path: `pool/${md5.slice(0, 2)}/${md5.slice(2)}.gz`, md5 });
const sdpFiles = [
  { name: "unitpics/ArmCom.dds", md5: "aa01" },
  { name: "sounds/shot.wav", md5: "bb02" },
];
const entries = new Map([
  ["aa01", entry("aa01")],
  ["bb02", entry("bb02")],
]);
const contents = { aa01: "picture", bb02: "sound" };

// A reader on one end of a channel, the helper's side on the other, over the store `get`.
function connected(get, options) {
  const { port1, port2 } = new MessageChannel();
  serveGameFiles(port1, fileIndex(sdpFiles, entries), get);
  const reader = gameFileReader(port2, options);
  return {
    ...reader,
    close: () => {
      port1.close();
      port2.close();
    },
  };
}

const gzipped = (e) => Promise.resolve(new Blob([gzipSync(contents[e.md5])]));
const text = (bytes) => new TextDecoder().decode(bytes);

test("the index finds a game path in any case", () => {
  const index = fileIndex(sdpFiles, entries);
  assert.equal(index.get("unitpics/armcom.dds"), entries.get("aa01"));
  assert.equal(index.size, 2);
});

test("a game file is read unpacked, and counted", async () => {
  const files = connected(gzipped);
  assert.equal(text(await files.read("UNITPICS/armcom.dds")), "picture");
  assert.deepEqual(files.stats, { files: 1, bytes: 7 });
  files.close();
});

test("a read's priority reaches the store's entry (BAR's music is fetched at low priority)", async () => {
  const asked = [];
  const files = connected((e) => {
    asked.push(e.priority);
    return gzipped(e);
  });
  await files.read("sounds/shot.wav", { priority: "low" });
  await files.read("unitpics/armcom.dds");
  assert.deepEqual(asked, ["low", undefined]);
  files.close();
});

test("a path the game does not have reads as null", async () => {
  const files = connected(gzipped);
  assert.equal(await files.read("maps/ground.dds"), null);
  files.close();
});

test("a file that cannot be read rejects with its path", async () => {
  const files = connected(() => Promise.reject(new Error("HTTP 404")));
  await assert.rejects(files.read("sounds/shot.wav"), /sounds\/shot.wav: HTTP 404/);
  files.close();
});

test("a read that waits for no other is answered while the rest take their turns", async () => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const get = async (e) => {
    if (e.md5 === "bb02") await held;
    return gzipped(e);
  };
  const files = connected(get, { concurrency: 1 });
  const sound = files.read("sounds/shot.wav");
  assert.equal(text(await files.readNow("unitpics/armcom.dds")), "picture");
  release();
  assert.equal(text(await sound), "sound");
  files.close();
});

test("a file that the host does not have is told from one that did not come", async () => {
  const failing = (reason) => () => Promise.reject(Object.assign(new Error("no"), { reason }));
  for (const [reason, missing] of [
    ["missing", true],
    ["network", false],
  ]) {
    const files = connected(failing(reason));
    await assert.rejects(files.read("sounds/shot.wav"), { missing });
    files.close();
  }
});

test("no more than the limit run at once; the others wait their turn", async () => {
  const limited = limiter(2);
  let running = 0;
  let most = 0;
  const order = [];
  const call = (n) => async () => {
    running++;
    most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, 5));
    order.push(n);
    running--;
    return n;
  };
  const results = await Promise.all([1, 2, 3, 4, 5].map((n) => limited(call(n))));
  assert.deepEqual(results, [1, 2, 3, 4, 5]);
  assert.equal(most, 2);
  assert.deepEqual(order, [1, 2, 3, 4, 5]);
});

test("a failed call frees its place", async () => {
  const limited = limiter(1);
  await assert.rejects(limited(() => Promise.reject(new Error("no"))));
  assert.equal(await limited(async () => "next"), "next");
});
