// The samplers the passes share (webgpu's passes/frame-passes.ts's): the map-wide textures clamped at
// the map's edges (minimap, tiles, splat distribution, blend normals) and
// repeated ones (splat detail normals) with the tiles' anisotropy, and the
// models' textures with the models' anisotropy, and the icons' (with the atlas's mip levels). Made
// again when the quality changes.
import type { Quality } from "../../../scene/dist/index.js";
import { type GlCaps, linearSampler } from "./textures.ts";

export class GlSamplers {
  map: WebGLSampler;
  repeat: WebGLSampler;
  model: WebGLSampler;
  readonly icon: WebGLSampler;
  private readonly gl: WebGL2RenderingContext;
  private readonly caps: GlCaps;

  constructor(gl: WebGL2RenderingContext, caps: GlCaps) {
    this.gl = gl;
    this.caps = caps;
    this.map = linearSampler(gl, caps, { repeat: false });
    this.repeat = linearSampler(gl, caps, { repeat: true, anisotropy: 4 });
    this.model = linearSampler(gl, caps, { repeat: true, anisotropy: 4 });
    this.icon = linearSampler(gl, caps, { repeat: false });
  }

  /** The anisotropy of the quality settings (webgpu's passes/frame-passes.ts setQuality, UnitModels.setAnisotropy). */
  setQuality(quality: Quality): void {
    const { gl, caps } = this;
    for (const s of [this.map, this.repeat, this.model]) gl.deleteSampler(s);
    this.map = linearSampler(gl, caps, { repeat: false, anisotropy: quality.tileAnisotropy });
    this.repeat = linearSampler(gl, caps, { repeat: true, anisotropy: quality.tileAnisotropy });
    this.model = linearSampler(gl, caps, { repeat: true, anisotropy: quality.modelAnisotropy });
  }
}
