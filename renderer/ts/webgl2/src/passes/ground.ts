// The ground's textures beyond the minimap (webgpu's passes/ground.ts's counterpart):
// the tiles as an array texture (BC1, or the phone set's ASTC or ETC2), the splat distribution, the four splat
// detail normals as one array texture, the blend normals and the specular texture; a white
// stand-in for what is missing, whose flag in the Ground block is off. The
// block's bytes are ground-data.ts groundUniforms's, as the WebGPU side's.
import {
  GROUND_UNIFORM_BYTES,
  GroundBlock,
  type GroundTextures,
  groundBytes,
  type TextureData,
} from "../../../scene/dist/index.js";
import {
  type GlCaps,
  uploadArrayTexture,
  uploadTexture,
  uploadTiles,
  whiteTexture,
} from "../backend/textures.ts";

interface GroundGlTextures {
  tiles: WebGLTexture;
  distribution: WebGLTexture;
  splatNormals: WebGLTexture;
  blendNormals: WebGLTexture;
  specular: WebGLTexture;
}

export class GroundGl {
  readonly uniforms: WebGLBuffer;
  tiles!: WebGLTexture;
  distribution!: WebGLTexture;
  splatNormals!: WebGLTexture;
  blendNormals!: WebGLTexture;
  specular!: WebGLTexture;
  bytes = 0;
  private readonly gl: WebGL2RenderingContext;
  private readonly caps: GlCaps;
  private readonly block = new GroundBlock();
  private on = true;

  constructor(gl: WebGL2RenderingContext, caps: GlCaps) {
    this.gl = gl;
    this.caps = caps;
    this.uniforms = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniforms);
    gl.bufferData(gl.UNIFORM_BUFFER, GROUND_UNIFORM_BYTES, gl.STATIC_DRAW);
    this.set(null);
  }

  /** Draws `ground` from now on. If a texture cannot be uploaded, the textures drawn so far stay. */
  set(ground: GroundTextures | null): void {
    const next = this.upload(ground);
    this.deleteTextures();
    Object.assign(this, next);
    this.block.set(ground);
    this.bytes = ground ? groundBytes(ground) : 0;
    this.writeUniforms();
  }

  // The textures of `ground`, or white stand-ins; none is kept if one fails.
  private upload(ground: GroundTextures | null): GroundGlTextures {
    const { gl, caps } = this;
    const made: WebGLTexture[] = [];
    const keep = (t: WebGLTexture) => {
      made.push(t);
      return t;
    };
    const texture = (t: TextureData | null) =>
      keep(t ? uploadTexture(gl, caps, t) : whiteTexture(gl));
    try {
      return {
        tiles: keep(ground?.tiles ? uploadTiles(gl, caps, ground.tiles) : whiteTexture(gl, 1)),
        distribution: texture(ground?.distribution ?? null),
        splatNormals: keep(
          ground?.splatNormals
            ? uploadArrayTexture(gl, caps, ground.splatNormals)
            : whiteTexture(gl, 4),
        ),
        blendNormals: texture(ground?.blendNormals ?? null),
        specular: texture(ground?.specular ?? null),
      };
    } catch (e) {
      for (const t of made) gl.deleteTexture(t);
      throw e;
    }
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
    const { gl } = this;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniforms);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.block.bytes(this.on));
  }

  private deleteTextures(): void {
    if (!this.tiles) return;
    for (const t of [
      this.tiles,
      this.distribution,
      this.splatNormals,
      this.blendNormals,
      this.specular,
    ])
      this.gl.deleteTexture(t);
  }
}
