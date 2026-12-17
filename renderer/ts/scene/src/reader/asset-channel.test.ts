import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSET_TIMEOUT_MS, AssetChannel, type PollClock } from "./asset-channel.ts";
import type { AssetAnswer } from "./interface-reader.ts";
import { AssetStatus } from "./render-interface.generated.ts";

// A clock whose waits pass at once and move its time on.
function fakeClock(): PollClock {
  let now = 0;
  return {
    now: () => now,
    wait: async (ms) => {
      now += ms;
    },
  };
}

// An engine side that answers each request after `looks` looks with `status` (null: never).
function engineSide(status: number | null, looks = 3) {
  let sequence = 0;
  let seen = 0;
  const asked: string[] = [];
  return {
    asked,
    requestAsset(path: string) {
      asked.push(path);
      seen = 0;
      return ++sequence;
    },
    readAssetAnswer(): AssetAnswer | null {
      if (status === null || ++seen < looks) return null;
      return { requestSequence: sequence, status, byteLength: 2, dataOffset: 0 };
    },
    assetBytes: () => new Uint8Array([1, 2]),
  };
}

test("an answered request gives the file's bytes", async () => {
  const channel = new AssetChannel(engineSide(AssetStatus.Ok), fakeClock());
  assert.deepEqual(await channel.find("maps/a.dds"), new Uint8Array([1, 2]));
});

test("a file the engine does not have is null", async () => {
  const channel = new AssetChannel(engineSide(AssetStatus.NotFound), fakeClock());
  assert.equal(await channel.find("maps/none.dds"), null);
});

test("a request never answered fails once its time is up", async () => {
  const clock = fakeClock();
  const channel = new AssetChannel(engineSide(null), clock);
  await assert.rejects(channel.find("maps/late.dds"), /no answer for asset maps\/late.dds/);
  assert.ok(clock.now() >= ASSET_TIMEOUT_MS);
});

test("requests go one at a time, and a failed one does not stop the next", async () => {
  const side = engineSide(null);
  const channel = new AssetChannel(side, fakeClock());
  const first = channel.find("a");
  const second = channel.find("b");
  await assert.rejects(first);
  await assert.rejects(second);
  assert.deepEqual(side.asked, ["a", "b"]);
});
