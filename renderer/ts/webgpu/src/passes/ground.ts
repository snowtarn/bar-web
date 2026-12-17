// The ground's textures beyond the minimap, on the GPU (render interface v6's
// ground record names them; the page reads and arranges them): the map's tiles at
// full resolution as pages of a BC1 texture array, the splat distribution, the
// four splat detail normal textures as one array, the map-wide blend normals and
// the map's specular texture.
// Whatever is missing is a 1x1 placeholder and its flag in the uniforms is off;
// the terrain shader (shaders/terrain.wgsl) does what the engine's SMF
// shader does with what is there.
import {
  blockOf,
  copyExtent,
  GROUND_UNIFORM_BYTES,
  GroundBlock,
  type GroundTextures,
  groundBytes,
  type TextureData,
  type TileArray,
  textureSize,
  tileShape,
} from "../../../scene/dist/index.js";
import { uploadTexture } from "../backend/textures.ts";

export class GroundGpu {
  readonly uniforms: GPUBuffer;
  private textures: GPUTexture[] = [];
  private views: GPUTextureView[] = [];
  /** The specular texture's view (bound after the ground's normals). */
  specularView!: GPUTextureView;
  private readonly device: GPUDevice;
  private readonly block = new GroundBlock();
  private on = true;
  bytes = 0;

  constructor(device: GPUDevice) {
    this.device = device;
    this.uniforms = device.createBuffer({
      size: GROUND_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.set(null);
  }

  /** The views the terrain binds: tiles, distribution, splat normals, blend normals. */
  get resources(): GPUTextureView[] {
    return this.views;
  }

  // The old textures go only once the new ones are made: a texture that fails
  // to upload leaves the ground as it was, not bound to destroyed textures.
  set(ground: GroundTextures | null): void {
    const old = this.textures;
    const d = this.device;
    const tiles = ground?.tiles ? tileTexture(d, ground.tiles) : placeholder(d, 1);
    const distribution = ground?.distribution
      ? uploadTexture(d, ground.distribution)
      : placeholder(d);
    const normals = ground?.splatNormals ? arrayTexture(d, ground.splatNormals) : placeholder(d, 4);
    const blend = ground?.blendNormals ? uploadTexture(d, ground.blendNormals) : placeholder(d);
    const specular = ground?.specular ? uploadTexture(d, ground.specular) : placeholder(d);
    this.textures = [tiles, distribution, normals, blend, specular];
    for (const t of old) t.destroy();
    this.specularView = specular.createView();
    const array: GPUTextureViewDescriptor = { dimension: "2d-array" };
    this.views = [tiles.createView(array), distribution.createView(), normals.createView(array)];
    this.views.push(blend.createView());
    this.block.set(ground);
    this.writeUniforms();
    this.bytes = ground ? groundBytes(ground) : 0;
  }

  /** Whether the textures are drawn (off: the minimap alone, the textures kept). */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    this.writeUniforms();
  }

  private writeUniforms(): void {
    this.device.queue.writeBuffer(this.uniforms, 0, this.block.bytes(this.on));
  }
}

function tileTexture(device: GPUDevice, tiles: TileArray): GPUTexture {
  const layers = tiles.pagesX * tiles.pagesZ;
  const { format, size } = tileShape(tiles);
  const block = blockOf(format);
  const texture = device.createTexture({
    size: [size, size, layers],
    format,
    mipLevelCount: tiles.levels.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  tiles.levels.forEach((data, mip) => {
    const texels = Math.max(1, size >> mip);
    const [w, h] = copyExtent(format, { width: texels, height: texels });
    const layout = { bytesPerRow: (w / block.width) * block.bytes, rowsPerImage: h / block.height };
    device.queue.writeTexture({ texture, mipLevel: mip }, data, layout, [w, h, layers]);
  });
  return texture;
}

// Textures of one size and format as the layers of one array texture.
function arrayTexture(device: GPUDevice, layers: TextureData[]): GPUTexture {
  const [first] = layers;
  if (!first?.levels[0]) throw new Error("an array texture without layers");
  const texture = device.createTexture({
    size: [...textureSize(first), layers.length],
    format: first.format,
    mipLevelCount: first.levels.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  layers.forEach((layer, z) => {
    layer.levels.forEach((level, mip) => {
      const layout = { bytesPerRow: level.bytesPerRow, rowsPerImage: level.rowsPerImage };
      const [w, h] = copyExtent(layer.format, level);
      device.queue.writeTexture({ texture, mipLevel: mip, origin: [0, 0, z] }, level.data, layout, [
        w,
        h,
        1,
      ]);
    });
  });
  return texture;
}

// A white 1x1 texture with `layers` layers.
function placeholder(device: GPUDevice, layers = 0): GPUTexture {
  const texture = device.createTexture({
    size: [1, 1, Math.max(1, layers)],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let z = 0; z < Math.max(1, layers); z++)
    device.queue.writeTexture(
      { texture, origin: [0, 0, z] },
      Uint8Array.of(255, 255, 255, 255),
      {},
      [1, 1, 1],
    );
  return texture;
}
