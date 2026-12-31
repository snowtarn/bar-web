// Whether a 64-bit engine may use memory above 4 GiB. V8's baseline compiler once read it wrongly
// (engine/wasm/node/splat-check.mjs). The check takes more than 4 GiB for a moment, far more than most
// games: Windows counts them against what all programs together may have, and may refuse them.

import { checkSplat } from "../../../engine/wasm/node/splat-check.mjs";
import { WASM32 } from "../../ui/engine-support.mjs";

const NO_MEMORY = "memory";

async function checkedIfRoom(check) {
  try {
    return await check();
  } catch (error) {
    if (error instanceof RangeError) return { ok: true, skipped: NO_MEMORY };
    throw error;
  }
}

// The check's {ok, value}, or {ok, skipped: why}. Throws in a browser with the bug.
export async function checkWideMemory(arch, check = checkSplat) {
  if (arch === WASM32) return { ok: true, skipped: WASM32 };
  const splat = await checkedIfRoom(check);
  if (splat.ok) return splat;
  throw new Error(
    `this browser reads ${splat.value} instead of 0.75 with v128.load32_splat above 4 GiB (V8 Liftoff bug); it would desync`,
  );
}

// Whether the engine has to stay below 4 GiB, where the bug is not: this browser was not checked.
export const staysBelow = ({ skipped }) => skipped === NO_MEMORY;
