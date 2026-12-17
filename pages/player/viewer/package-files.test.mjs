import assert from "node:assert/strict";
import { test } from "node:test";
import { gzip, sdpBytes } from "../../../tests/fixtures/player/replay-files.mjs";
import { gameFiles, gamePackage, packageInStores } from "./package-files.mjs";

const GAME = "Beyond All Reason test-1-abc";
const MODEL = new TextEncoder().encode("model bytes");

// A content directory `store` with one game of one file, served by a fake fetch.
function content(store = "/c", game = GAME) {
  const md5 = "0123456789abcdef0123456789abcdef";
  const files = new Map([
    [
      `${store}/rapid/repos-cdn.beyondallreason.dev/byar/versions.gz`,
      gzip(new TextEncoder().encode(`byar:test,${"f".repeat(32)},,${game}\n`)),
    ],
    [
      `${store}/packages/${"f".repeat(32)}.sdp`,
      gzip(sdpBytes([{ name: "objects3d/Units/ArmPW.s3o", md5 }])),
    ],
    [`${store}/pool/01/23456789abcdef0123456789abcdef.gz`, gzip(MODEL)],
  ]);
  return async (url) => {
    const blob = files.get(url);
    return { ok: blob !== undefined, status: blob ? 200 : 404, blob: async () => blob };
  };
}

test("reads a game's file by its path, in any case", async () => {
  const read = await gameFiles("/c", GAME, content());
  assert.deepEqual(await read("objects3d/units/armpw.s3o"), MODEL);
});

test("a path the game does not have is null", async () => {
  const read = await gameFiles("/c", GAME, content());
  assert.equal(await read("objects3d/units/missing.s3o"), null);
});

test("an unknown game is refused", async () => {
  await assert.rejects(gameFiles("/c", "another game", content()), /no rapid package/);
});

test("the package lists its files' names", async () => {
  const { names } = await gamePackage("/c", GAME, content());
  assert.deepEqual(names, ["objects3d/Units/ArmPW.s3o"]);
});

// Two fake fetches as one: the first answer that is not a 404.
const either = (a, b) => async (url) => {
  const answer = await a(url);
  return answer.ok ? answer : b(url);
};

test("the game is taken from the first store that has it", async () => {
  const fetchFn = either(content("/dev", "another game"), content("/prod"));
  const { names } = await packageInStores(["/dev", "/prod"], GAME, fetchFn);
  assert.deepEqual(names, ["objects3d/Units/ArmPW.s3o"]);
});

test("a store that cannot be read is passed by", async () => {
  const { names } = await packageInStores(["/missing", "/c"], GAME, content());
  assert.deepEqual(names, ["objects3d/Units/ArmPW.s3o"]);
});

test("no store with the game gives the last refusal", async () => {
  await assert.rejects(packageInStores(["/c"], "another game", content()), /no rapid package/);
});
