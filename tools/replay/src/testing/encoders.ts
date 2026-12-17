// Helpers for tests that run the pinned encoders.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { RgbaImage } from "../../../../renderer/ts/assets/src/index.ts";
import type { Encoders } from "../textures/encoders.ts";
import { textureToolsDir } from "../textures/texture-tools.ts";

/** The pinned encoders (fastest ASTC preset), where scripts/install-texture-tools.sh installed them. */
export function installed(): Encoders | null {
  const tools = textureToolsDir();
  return existsSync(join(tools, "bin", "astcenc")) ? { tools, astcQuality: "-fast" } : null;
}

/** A smooth opaque picture: colour ramps across and down. */
export function picture(width: number, height: number): RgbaImage {
  const data = Uint8Array.from({ length: width * height * 4 }, (_, i) => {
    const [p, c] = [i >> 2, i & 3];
    return c === 3 ? 255 : (p % width) * 6 + Math.floor(p / width) * 8 + c * 20;
  });
  return { width, height, data };
}
