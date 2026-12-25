// The shade of the hills (scene's ground-shade.ts) as a texture, which the ground and the models
// read (shaders/include/ground-shade.wgsl): made when it is first asked for, then kept current with
// the terrain.
import { type Frame, GroundShade, type TerrainRect, uploadsOf } from "../../../scene/dist/index.js";
import { halfFloat } from "../backend/half-floats.ts";

const NO_SHADE = -65504;

export class GroundShadeGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private texture: GPUTexture;
  private shade: GroundShade | null = null;

  constructor(device: GPUDevice) {
    this.device = device;
    this.texture = this.make(1, 1); // bound while the ground throws no shadow
    this.view = this.texture.createView();
    this.clear();
  }

  get bytes(): number {
    return this.texture.width * this.texture.height * 2;
  }

  /** Follows the frame's terrain, sun and quality; true if the view was replaced. */
  upload({ groundShaded, heightmap, terrain, uniforms }: Frame): boolean {
    const current = groundShaded ? this.shade?.sun === uniforms.shadowSun : this.shade === null;
    if (current) {
      for (const r of uploadsOf(this.shade?.update(terrain) ?? [])) this.write(r);
      return false;
    }
    this.shade = groundShaded ? new GroundShade(heightmap, terrain, uniforms.shadowSun) : null;
    this.texture.destroy();
    this.texture = this.make(this.shade?.width ?? 1, this.shade?.height ?? 1);
    this.view = this.texture.createView();
    if (this.shade) this.write(this.shade.all);
    else this.clear();
    return true;
  }

  private write({ x1, z1, x2, z2 }: TerrainRect): void {
    const { tops, width } = this.shade as GroundShade;
    const [across, rows] = [x2 - x1 + 1, z2 - z1 + 1];
    const texels = new Uint16Array(across * rows);
    let at = 0;
    for (let z = z1; z <= z2; z++)
      for (let x = x1; x <= x2; x++) texels[at++] = halfFloat(tops[z * width + x] as number);
    this.put(texels, x1, z1, across, rows);
  }

  private clear(): void {
    this.put(Uint16Array.of(halfFloat(NO_SHADE)), 0, 0, 1, 1);
  }

  private put(
    texels: Uint16Array<ArrayBuffer>,
    x: number,
    z: number,
    across: number,
    rows: number,
  ) {
    this.device.queue.writeTexture(
      { texture: this.texture, origin: [x, z] },
      texels,
      { bytesPerRow: across * 2, rowsPerImage: rows },
      [across, rows],
    );
  }

  private make(width: number, height: number): GPUTexture {
    return this.device.createTexture({
      size: [width, height],
      format: "r16float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
  }
}
