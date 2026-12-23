import assert from "node:assert/strict";
import { test } from "node:test";
import { playerTransport, sideFile } from "./transport.mjs";

function fakes() {
  const asked = [];
  const player = {
    manifest: { frames: { first: 0, perSecond: 30 } },
    lastFrame: 900,
    frame: 120,
    seek: (frame) => {
      asked.push(["seek", frame]);
      return Promise.resolve();
    },
  };
  const viewer = {
    playback: { paused: false, wantedSpeed: 2 },
    setPlayback: (p) => asked.push(["playback", p]),
  };
  return { player, viewer, asked };
}

test("the transport reads the player's time and the renderer's playback", () => {
  const { player, viewer } = fakes();
  const t = playerTransport(player, viewer);
  assert.deepEqual(
    [t.first, t.last, t.perSecond, t.frame(), t.paused(), t.speed()],
    [0, 900, 30, 120, false, 2],
  );
});

test("the end is the replay's last frame", () => {
  const { player, viewer } = fakes();
  const t = playerTransport(player, viewer);
  assert.equal(t.atEnd(), false);
  player.frame = 900;
  assert.equal(t.atEnd(), true);
});

test("play, pause and speed go through the renderer; seeking to the player", async () => {
  const { player, viewer, asked } = fakes();
  const t = playerTransport(player, viewer);
  t.setPlayback(4, true);
  await t.seek(300);
  assert.deepEqual(asked, [
    ["playback", { speed: 4, paused: true }],
    ["seek", 300],
  ]);
});

test("a side file that is missing or broken is null", async () => {
  const missing = async () => ({ ok: false });
  const broken = async () => {
    throw new Error("offline");
  };
  const present = async () => ({ ok: true, json: async () => ({ version: 1 }) });
  assert.equal(await sideFile("http://x/rec/", "stats.json", missing), null);
  assert.equal(await sideFile("http://x/rec/", "stats.json", broken), null);
  assert.deepEqual(await sideFile("http://x/rec/", "stats.json", present), { version: 1 });
});
