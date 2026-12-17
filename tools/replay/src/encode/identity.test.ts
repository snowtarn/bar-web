import assert from "node:assert/strict";
import { test } from "node:test";
import { demoIdentity } from "./identity.ts";

function demo(): Uint8Array {
  const script =
    "[GAME]\n{\n\tGameType=Beyond All Reason test-1;\n\tMapName=Isidis crack 1.1;\n}\n";
  const headerSize = 352;
  const bytes = new Uint8Array(headerSize + script.length);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("spring demofile"), 0);
  view.setInt32(20, headerSize, true);
  bytes.set(new TextEncoder().encode("2026.09.03"), 24);
  bytes.set(
    Uint8Array.from({ length: 16 }, (_, i) => i * 17),
    280,
  );
  view.setInt32(304, script.length, true);
  bytes.set(new TextEncoder().encode(script), headerSize);
  return bytes;
}

test("a replay's identity comes from its demo header and start script", () => {
  assert.deepEqual(demoIdentity(demo(), "a.sdfz", "abc"), {
    id: "00112233445566778899aabbccddeeff",
    fileName: "a.sdfz",
    sha256: "abc",
    engineVersion: "2026.09.03",
    gameVersion: "Beyond All Reason test-1",
    map: "Isidis crack 1.1",
  });
});

test("a file that is not a demo is refused", () => {
  assert.throws(() => demoIdentity(new Uint8Array(400), "x", ""), /not a demo file/);
});
