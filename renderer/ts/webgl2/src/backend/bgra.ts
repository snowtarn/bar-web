// WebGL2 has no BGRA texture format (WebGPU's bgra8unorm): such a texture goes up as RGBA8
// with its red and blue swapped (a map's uncompressed DDS files, e.g. Esker Creek's splat
// distribution and specular texture).
import type { TextureData, TextureLevelData } from "../../../scene/dist/index.js";

/** The texture as WebGL2 can take it: a BGRA one as RGBA (a copy), any other unchanged. */
export function withoutBgra(texture: TextureData): TextureData {
  if (texture.format !== "bgra8unorm") return texture;
  return { format: "rgba8unorm", levels: texture.levels.map(swapRedBlue) };
}

function swapRedBlue(level: TextureLevelData): TextureLevelData {
  const data = new Uint8Array(level.data);
  for (let i = 0; i + 3 < data.length; i += 4) {
    const blue = data[i] as number;
    data[i] = data[i + 2] as number;
    data[i + 2] = blue;
  }
  return { ...level, data };
}
