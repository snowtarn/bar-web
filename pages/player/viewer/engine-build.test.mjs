import assert from "node:assert/strict";
import { test } from "node:test";
import { WASM32, WASM64 } from "../../ui/engine-support.mjs";
import { asksForLink, viewerArch, watchesLive } from "./engine-build.mjs";

const at = (query) => new URLSearchParams(query);
const BROWSER = { coarse: false, memory64: true, deviceMemory: 8 };
const OLD = { ...BROWSER, memory64: false };

test("a battle watched live runs the 32-bit build where the browser has no 64-bit memory", () => {
  assert.equal(viewerArch(at("net=parent"), OLD), WASM32);
  assert.equal(viewerArch(at("net=parent"), BROWSER), WASM64);
});

test("a battle watched live on a phone under 8 GB runs wasm32, a replay stays on wasm64", () => {
  const phone = { ...BROWSER, coarse: true, deviceMemory: 4 };
  assert.equal(viewerArch(at("net=parent"), phone), WASM32);
  assert.equal(viewerArch(at("replay=abc"), phone), WASM64);
});

test("a replay stays on wasm64 unless the address asks for the 32-bit build", () => {
  assert.equal(viewerArch(at("replay=abc"), OLD), WASM64);
  assert.equal(viewerArch(at("replay=abc&wasm=32"), BROWSER), WASM32);
  assert.equal(viewerArch(at("net=parent&wasm=64"), OLD), WASM64);
});

test("only the online page's frame counts as live", () => {
  assert.equal(watchesLive(at("game=live")), false);
  assert.equal(watchesLive(at("net=parent")), true);
  assert.equal(watchesLive(at("net=other&replay=x")), false);
});

test("a site's engine page with no replay and no battle asks for a link", () => {
  const site = { engine: { manifest: "/engine/x/manifest.json" } };
  assert.equal(asksForLink(at(""), site), true);
  assert.equal(asksForLink(at("replay=abc"), site), false);
  assert.equal(asksForLink(at("net=parent"), site), false);
  assert.equal(asksForLink(at(""), {}), false); // the developer's page plays its own replay
});
