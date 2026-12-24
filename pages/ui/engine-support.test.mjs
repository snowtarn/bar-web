import assert from "node:assert/strict";
import { test } from "node:test";
import {
  archParam,
  ENGINE_NEEDS,
  engineArch,
  engineChoice,
  engineDevice,
  engineMissing,
  hasMemory64,
  toldMemory,
  WASM32,
  WASM64,
} from "./engine-support.mjs";

const DESKTOP = { coarse: false, memory64: true, deviceMemory: 8 };

test("a desktop computer with 64-bit WebAssembly can run the engine", () => {
  assert.equal(engineMissing(DESKTOP), null);
  assert.equal(engineMissing({ ...DESKTOP, deviceMemory: undefined }), null);
});

test("a phone is judged by its browser, as a computer is", () => {
  assert.equal(engineMissing({ ...DESKTOP, coarse: true }), null);
  assert.equal(engineMissing({ coarse: true, memory64: false }), ENGINE_NEEDS.memory64);
});

test("an old browser or too little memory each say what is missing", () => {
  assert.equal(engineMissing({ ...DESKTOP, memory64: false }), ENGINE_NEEDS.memory64);
  assert.equal(engineMissing({ ...DESKTOP, deviceMemory: 2 }), ENGINE_NEEDS.memory);
});

test("the engine page also needs to be cross-origin isolated", () => {
  assert.equal(engineMissing({ ...DESKTOP, isolated: false }), ENGINE_NEEDS.isolated);
  assert.equal(engineMissing({ ...DESKTOP, isolated: true }), null);
});

test("64-bit memory is asked of WebAssembly itself", () => {
  assert.equal(hasMemory64({ validate: () => true }), true);
  const refusing = {
    validate: () => {
      throw new Error("no");
    },
  };
  assert.equal(hasMemory64(refusing), false);
  assert.equal(hasMemory64(null), false);
});

test("the device is read from the browser; isolation only when asked", () => {
  const env = {
    matchMedia: () => ({ matches: true }),
    WebAssembly: { validate: () => true },
    navigator: { deviceMemory: 4 },
    crossOriginIsolated: true,
  };
  assert.deepEqual(engineDevice(env), { coarse: true, memory64: true, deviceMemory: 4 });
  assert.equal(engineDevice(env, { withIsolation: true }).isolated, true);
});

test("Brave's memory, which it makes up, counts as untold", () => {
  assert.equal(toldMemory({ deviceMemory: 4 }), 4);
  assert.equal(toldMemory({ deviceMemory: 0.5, brave: {} }), undefined);
  assert.equal(toldMemory(undefined), undefined);
});

test("the engine filter stays on where the engine may not run, saying why", () => {
  assert.equal(engineChoice(true, null).disabled, false);
  assert.equal(engineChoice(true, null).label, "Also show replays that run in the game engine");
  const old = engineChoice(true, ENGINE_NEEDS.memory64);
  assert.deepEqual([old.hidden, old.disabled], [false, false]);
  assert.equal(old.title, ENGINE_NEEDS.memory64);
  assert.equal(engineChoice(false, null).hidden, true);
});

test("the 32-bit build needs no 64-bit memory", () => {
  assert.equal(engineMissing({ ...DESKTOP, memory64: false }, WASM32), null);
  assert.equal(engineMissing({ ...DESKTOP, coarse: true, memory64: false }, WASM32), null);
});

test("a page runs wasm64 where the browser has 64-bit memory, else wasm32 where it offers it", () => {
  assert.equal(engineArch(null, DESKTOP, true), WASM64);
  assert.equal(engineArch(null, { ...DESKTOP, memory64: false }, true), WASM32);
  assert.equal(engineArch(null, { ...DESKTOP, memory64: false }, false), WASM64);
});

test("a phone that tells under 8 GB runs wasm32 where it is offered", () => {
  const phone = (deviceMemory) => ({ ...DESKTOP, coarse: true, deviceMemory });
  assert.equal(engineArch(null, phone(4), true), WASM32);
  assert.equal(engineArch(null, phone(8), true), WASM64);
  assert.equal(engineArch(null, phone(undefined), true), WASM64);
  assert.equal(engineArch(null, phone(4), false), WASM64);
  assert.equal(engineArch(null, { ...DESKTOP, deviceMemory: 4 }, true), WASM64);
});

test("the address's wasm=32 or wasm=64 chooses the build", () => {
  const asked = (query) => archParam(new URLSearchParams(query));
  assert.equal(asked("wasm=32"), WASM32);
  assert.equal(asked("wasm=64"), WASM64);
  assert.equal(asked(""), null);
  assert.throws(() => asked("wasm=16"), /wasm= must be 32 or 64/);
  assert.equal(engineArch(asked("wasm=32"), DESKTOP, false), WASM32);
  assert.equal(
    engineArch(asked("wasm=64"), { ...DESKTOP, coarse: true, deviceMemory: 4 }, true),
    WASM64,
  );
});
