// What ground is made of (webgpu's passes/ground-matter.ts) as the layers of one texture, and after them the
// water's waves: the terrain's shader has no texture unit left for a texture of theirs. Made when a quality
// first has looks; each matter takes a tenth of a second or more, so they come one at a time between frames.
import {
  MATTER_SIZE,
  MATTERS,
  matterTexture,
  type TextureData,
  type TextureLevelData,
  waveTexture,
} from "../../../scene/dist/index.js";
import { layeredTexture, whiteTexture, writeLayer } from "../backend/textures.ts";

const FLAT = 128; // no slope, level with its surroundings
const WAVES = MATTERS.length; // shaders/include/water-over.glsl WAVE_LAYER

export class GroundMatterGl {
  texture: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private made = false;
  private filled = false;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.texture = whiteTexture(gl, WAVES + 1);
  }

  /** Bytes it takes: a third more than its first level. */
  get bytes(): number {
    return this.made ? Math.round(MATTER_SIZE ** 2 * 4 * (WAVES + 1) * (4 / 3)) : 0;
  }

  /** Makes the texture once there are `looks`, and its matters once they are among them. */
  want(looks: boolean, matters: boolean): void {
    if (looks && !this.made) this.make();
    if (matters && !this.filled) {
      this.filled = true;
      void this.fill();
    }
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
  }

  private make(): void {
    const { gl } = this;
    this.made = true;
    gl.deleteTexture(this.texture);
    this.texture = layeredTexture(gl, MATTER_SIZE, WAVES + 1);
    for (const layer of MATTERS.keys()) writeLayer(gl, this.texture, layer, flat());
    writeLayer(gl, this.texture, WAVES, tiled(waveTexture()));
  }

  private async fill(): Promise<void> {
    for (const [layer, matter] of MATTERS.entries()) {
      await new Promise((resolve) => setTimeout(resolve));
      writeLayer(this.gl, this.texture, layer, matterTexture(matter));
    }
  }
}

function levelOf(side: number, data: Uint8Array): TextureLevelData {
  return { width: side, height: side, data, bytesPerRow: side * 4, rowsPerImage: side };
}

/** A layer without any relief. */
function flat(): TextureData {
  const levels: TextureLevelData[] = [];
  for (let side = MATTER_SIZE; side >= 1; side /= 2)
    levels.push(levelOf(side, new Uint8Array(side * side * 4).fill(FLAT)));
  return { format: "rgba8unorm", levels };
}

/** A square RGBA8 texture twice along each side, each mip level too: it is read as it was. */
export function tiled({ format, levels }: TextureData): TextureData {
  const last = levels.at(-1) as TextureLevelData; // one texel: the last level twice as large too
  return { format, levels: [...levels.map(twice), last] };
}

function twice({ width, data }: TextureLevelData): TextureLevelData {
  const row = width * 4;
  const out = new Uint8Array(data.length * 4);
  for (let y = 0; y < 2 * width; y++) {
    const texels = data.subarray((y % width) * row, ((y % width) + 1) * row);
    out.set(texels, 2 * y * row);
    out.set(texels, (2 * y + 1) * row);
  }
  return levelOf(2 * width, out);
}
