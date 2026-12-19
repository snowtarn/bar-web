// Whether this device can run the engine: 64-bit WebAssembly memory (unless the page offers the
// wasm32 build), enough memory where the browser says, and on the engine page cross-origin
// isolation for the engine's threads.

// The two builds of the engine an engine package carries (pages/site/engine-package.ts).
export const WASM64 = "wasm64";
export const WASM32 = "wasm32";
const ARCH_PARAMS = { 32: WASM32, 64: WASM64 };

// The smallest module with a 64-bit memory.
const MEMORY64_MODULE = Uint8Array.of(
  0x00,
  0x61,
  0x73,
  0x6d,
  0x01,
  0x00,
  0x00,
  0x00,
  0x05,
  0x03,
  0x01,
  0x04,
  0x01,
);

// navigator.deviceMemory below this: the engine, which holds over 3 GB, does not fit.
const ENGINE_MIN_MEMORY_GB = 4;

export const ENGINE_NEEDS = {
  memory64: "Engine replays need a browser with 64-bit WebAssembly, such as a current Chrome",
  memory: "Engine replays need a device with more memory",
  isolated: "This page is not set up to run the engine here",
};

export function hasMemory64(wasm = globalThis.WebAssembly) {
  try {
    return Boolean(wasm?.validate(MEMORY64_MODULE));
  } catch {
    return false;
  }
}

// `wasm=32` or `wasm=64` (tests), or null.
export function archParam(params) {
  if (!params.has("wasm")) return null;
  const arch = ARCH_PARAMS[params.get("wasm")];
  if (!arch) throw new Error(`wasm= must be 32 or 64, not ${params.get("wasm")}`);
  return arch;
}

// A phone that tells less memory than this runs the 32-bit build, which needs less: Chrome's
// navigator.deviceMemory is rounded down to a power of two and at most 8, so a phone under 8 GB
// tells 4 or less. Browsers that tell nothing keep wasm64.
const WASM64_PHONE_MIN_GB = 8;

const smallPhone = ({ coarse, deviceMemory }) =>
  Boolean(coarse) && typeof deviceMemory === "number" && deviceMemory < WASM64_PHONE_MIN_GB;

// `device`: engineDevice's. Without 64-bit memory and no wasm32 offered, wasm64 still, which the
// device check refuses.
export function engineArch(asked, device, offersWasm32) {
  if (asked) return asked;
  if (!offersWasm32) return WASM64;
  return device.memory64 && !smallPhone(device) ? WASM64 : WASM32;
}

// Brave tells a random amount at most the real one, as little as 0.5 GB on a desktop, so its
// answer is taken as none.
export const toldMemory = (nav) => (nav?.brave ? undefined : nav?.deviceMemory);

export function engineDevice(env = globalThis, { withIsolation = false } = {}) {
  return {
    coarse: env.matchMedia?.("(pointer: coarse)").matches ?? false,
    memory64: hasMemory64(env.WebAssembly),
    deviceMemory: toldMemory(env.navigator),
    ...(withIsolation ? { isolated: env.crossOriginIsolated === true } : {}),
  };
}

// The first thing missing, or null. A phone is judged as a computer is: by what its browser
// has, not by its size.
export function engineMissing({ memory64, deviceMemory, isolated }, arch = WASM64) {
  if (!memory64 && arch === WASM64) return ENGINE_NEEDS.memory64;
  if (typeof deviceMemory === "number" && deviceMemory < ENGINE_MIN_MEMORY_GB)
    return ENGINE_NEEDS.memory;
  if (isolated === false) return ENGINE_NEEDS.isolated;
  return null;
}

// The key of ENGINE_NEEDS that `missing` is, for reports.
export const needOf = (missing) =>
  Object.keys(ENGINE_NEEDS).find((k) => ENGINE_NEEDS[k] === missing);

const CHOICE_TITLE =
  "Replays played by the game's own engine, running in your browser (your browser runs the game itself, which needs a recent browser and some GB of memory)";

// The landing page's "engine replays" filter: shown but disabled where this device cannot run
// the engine, so that people see what they miss.
export function engineChoice(offered, missing) {
  if (!offered) return { hidden: true, disabled: true, label: "engine replays", title: "" };
  if (missing === null)
    return { hidden: false, disabled: false, label: "engine replays", title: CHOICE_TITLE };
  return {
    hidden: false,
    disabled: true,
    label: "engine replays (not on this browser)",
    title: missing,
  };
}
