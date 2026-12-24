// The heightmap on the GPU: the heights as a storage buffer (the terrain, the
// water, the rings, shadows and clouds read it) and their normals as an
// rg8snorm texture (ground-normals.ts), kept current with the frame's terrain:
// each upload writes what changed since the revision uploaded last (a
// rectangle's rows of heights, and the normals of the rectangle and the
// vertices around it), or everything when it fell further behind.
import {
  type Frame,
  groundNormalsIn,
  grownRect,
  type Heightmap,
  type TerrainCopy,
  type TerrainRect,
} from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";

const UNCHANGED: readonly TerrainRect[] = [];

export class TerrainHeightsGpu {
  readonly heights: GPUBuffer;
  readonly normals: GPUTexture;
  private readonly device: GPUDevice;
  private readonly map: Heightmap;
  private revision: number;

  constructor(device: GPUDevice, frame: Frame) {
    this.device = device;
    this.map = frame.heightmap;
    const { width, height } = this.map;
    this.heights = gpuBuffer(device, width * height * 4, GPUBufferUsage.STORAGE);
    this.normals = device.createTexture({
      size: [width, height],
      format: "rg8snorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.revision = frame.terrain.revision;
    this.write(this.whole());
  }

  /** Uploads the terrain's changes since the last upload, and says where they are. */
  update(terrain: TerrainCopy): readonly TerrainRect[] {
    if (terrain.revision === this.revision) return UNCHANGED;
    const rects = terrain.since(this.revision) ?? [this.whole()];
    this.revision = terrain.revision;
    for (const r of rects) this.write(r);
    return rects;
  }

  private whole(): TerrainRect {
    return { x1: 0, z1: 0, x2: this.map.width - 1, z2: this.map.height - 1 };
  }

  private write(r: TerrainRect): void {
    const { heights, width, height } = this.map;
    const queue = this.device.queue;
    const across = r.x2 - r.x1 + 1;
    for (let z = r.z1; z <= r.z2; z++) {
      const from = z * width + r.x1;
      queue.writeBuffer(this.heights, from * 4, heights, from, across);
    }
    const n = grownRect(r, 1, width, height);
    const nAcross = n.x2 - n.x1 + 1;
    const rows = n.z2 - n.z1 + 1;
    queue.writeTexture(
      { texture: this.normals, origin: [n.x1, n.z1] },
      groundNormalsIn(this.map, n),
      { bytesPerRow: nAcross * 2, rowsPerImage: rows },
      [nAcross, rows],
    );
  }
}
