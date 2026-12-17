// The engine's sleep switch (engine/recoil/wasm/SleepSkip.cpp): three 32-bit words in the engine's
// shared memory at the address `bar_sleep_control()` gave: skip (written here), then how many
// sleeps the engine skipped and how many it slept. A build without the switch gives address 0.

const SKIP = 0;
const SKIPPED = 1;
const SLEPT = 2;

// {set(skip), counts()}; both do nothing in a build without the switch.
export function sleepSwitch(memory, address) {
  if (!address) return { set() {}, counts: () => null };
  const words = new Int32Array(memory.buffer, address, 3);
  return {
    // Switches the engine's sleep after each simulation frame off (true) or on (false).
    set(skip) {
      Atomics.store(words, SKIP, skip ? 1 : 0);
    },
    counts() {
      return { skipped: Atomics.load(words, SKIPPED), slept: Atomics.load(words, SLEPT) };
    },
  };
}
