import assert from "node:assert/strict";
import { test } from "node:test";
import { gamesFor } from "./device.mjs";

const COMPUTER = { coarse: false, memory64: true, deviceMemory: 8, isolated: true };
const GB = 1e9;

const storageOf = (free) => ({
  getDirectory: async () => ({}),
  estimate: async () => ({ quota: free + GB, usage: GB }),
});

for (const [name, device, free, games] of [
  ["a computer", COMPUTER, 100 * GB, { players: 16, minutes: 30 }],
  [
    "one that tells no memory",
    { ...COMPUTER, deviceMemory: undefined },
    100 * GB,
    { players: 16, minutes: 30 },
  ],
  [
    "one with little memory",
    { ...COMPUTER, deviceMemory: 4 },
    100 * GB,
    { players: 4, minutes: 30 },
  ],
  ["one with little room", COMPUTER, 2 * GB, { players: 4, minutes: 30 }],
  ["a full one", COMPUTER, GB, { reason: "storage" }],
  ["a phone", { ...COMPUTER, coarse: true }, 100 * GB, { reason: "phone" }],
  ["an old browser", { ...COMPUTER, memory64: false }, 100 * GB, { reason: "memory64" }],
  ["a very small one", { ...COMPUTER, deviceMemory: 2 }, 100 * GB, { reason: "memory" }],
])
  test(`${name}: ${JSON.stringify(games)}`, async () =>
    assert.deepEqual(await gamesFor(device, storageOf(free)), games));

test("a browser that refuses storage is told so", async () => {
  const refusing = { getDirectory: async () => Promise.reject(new Error("SecurityError")) };
  assert.deepEqual(await gamesFor(COMPUTER, refusing), { reason: "storage" });
});
