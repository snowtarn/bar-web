// The heightmap on the GPU: the heights as a storage buffer (the terrain, the
// water, the rings, shadows and clouds read it) and their normals as an
// rg8snorm texture (ground-normals.ts), kept current with the frame's terrain:
// each upload writes what changed since the revision uploaded last (a
// rectangle's rows of heights, and the normals of the rectangle and the
// vertices around it), or everything when it fell further behind. Changes that fill most of the
// ground they lie on, as after a jump in a replay, go in one write: each is a message to the GPU's
// process, and tens of thousands of them hold up the picture.
import {
  boundsOf,
  type Frame,
  groundNormalsIn,
  grownRect,
  type Heightmap,
  type TerrainCopy,
  type TerrainRect,
} from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";

const UNCHANGED: readonly TerrainRect[] = [];

const areaOf = (r: TerrainRect) => (r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1);

/** What to upload for `rects`: the ground around them all where they fill half of it or more. */
export function uploadsOf(rects: readonly TerrainRect[]): readonly TerrainRect[] {
  const bounds = boundsOf(rects);
  const changed = rects.reduce((sum, r) => sum + areaOf(r), 0);
  return changed * 2 >= areaOf(bounds) ? [bounds] : rects;
}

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
    for (const r of uploadsOf(rects)) this.write(r);
    return rects;
  }

  private whole(): TerrainRect {
    return { x1: 0, z1: 0, x2: this.map.width - 1, z2: this.map.height - 1 };
  }

  private write(r: TerrainRect): void {
    this.writeHeights(r);
    this.writeNormals(grownRect(r, 1, this.map.width, this.map.height));
  }

  // Rows that take half the map's width or more go in one write, with the heights between them.
  private writeHeights(r: TerrainRect): void {
    const { width } = this.map;
    const across = r.x2 - r.x1 + 1;
    const step = across * 2 >= width ? r.z2 - r.z1 : 0; // rows to a write, beyond the first
    for (let z = r.z1; z <= r.z2; z += step + 1)
      this.writeSpan(z * width + r.x1, (z + step) * width + r.x2);
  }

  // The heights from index `first` to `last`.
  private writeSpan(first: number, last: number): void {
    const { heights } = this.map;
    this.device.queue.writeBuffer(this.heights, first * 4, heights, first, last - first + 1);
  }

  private writeNormals(r: TerrainRect): void {
    const across = r.x2 - r.x1 + 1;
    const rows = r.z2 - r.z1 + 1;
    this.device.queue.writeTexture(
      { texture: this.normals, origin: [r.x1, r.z1] },
      groundNormalsIn(this.map, r),
      { bytesPerRow: across * 2, rowsPerImage: rows },
      [across, rows],
    );
  }
}
