import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contentBase,
  handedGame,
  handedOver,
  reportConnect,
  requireSameRelease,
  withContentOrigin,
} from "./handover.mjs";

const GAME = {
  socket: "wss://relay.example/game?host=1.2.3.4&port=8452",
  script: "[GAME]\n{\n\tMyPlayerName=Tester;\n}\n",
  battle: { game: "Beyond All Reason test-1", map: "Some Map" },
  content: "https://live.example/content/",
};
const params = (query) => new URLSearchParams(query);

// A frame's window whose parent is the online page with `online` on it.
function framed(online) {
  const parent = { barOnline: online };
  return { parent };
}

test("without net=parent there is no hand-over", () => {
  assert.equal(handedOver(params("play=1"), framed({ game: GAME })), null);
});

test("with net=parent the game comes from the online page", () => {
  assert.deepEqual(handedGame(params("net=parent"), framed({ game: GAME })), GAME);
});

test("with net=parent outside the online page's frame the page refuses", () => {
  const alone = {};
  alone.parent = alone;
  assert.throws(() => handedOver(params("net=parent"), alone), /frame/);
  const foreign = {
    get parent() {
      return {
        get barOnline() {
          throw new Error("SecurityError");
        },
      };
    },
  };
  assert.throws(() => handedOver(params("net=parent"), foreign), /frame/);
});

test("the content's origin is allowed with a hand-over only", () => {
  assert.deepEqual(withContentOrigin(["https://site.example"], GAME), [
    "https://site.example",
    "https://live.example",
  ]);
  assert.deepEqual(withContentOrigin(["https://site.example"], null), ["https://site.example"]);
});

test("the online page hears once when the engine starts to connect", () => {
  let told = 0;
  const fed = [];
  const lines = reportConnect({ engineConnected: () => told++ }, (l) => fed.push(...l));
  lines(["[t=00:00:01] loading"]);
  lines(["[t=00:00:02][f=-000001] [CPreGame] using client IP 1.2.3.4 and port 8452"]);
  lines(["[CPreGame] using client IP 1.2.3.4 and port 8452"]);
  assert.equal(told, 1);
  assert.equal(fed.length, 3);
  assert.doesNotThrow(() => reportConnect(null, () => {})(["using client IP 1 and port 2"]));
});

test("the content's base has no trailing slash, as the data sources add one", () => {
  assert.equal(
    contentBase({ content: "https://live.example/content/" }),
    "https://live.example/content",
  );
  assert.equal(
    contentBase({ content: "https://live.example/content" }),
    "https://live.example/content",
  );
});

test("a page framed by one of another release refuses to run", () => {
  const from = (release) => framed({ game: GAME, release });
  assert.throws(() => requireSameRelease("BBBBBBBB", from("AAAAAAAA")), /AAAAAAAA frames BBBBBBBB/);
  requireSameRelease("AAAAAAAA", from("AAAAAAAA"));
  requireSameRelease("AAAAAAAA", from(undefined)); // a page outside a built site
  requireSameRelease(undefined, from(undefined));
  requireSameRelease("AAAAAAAA", {});
});
