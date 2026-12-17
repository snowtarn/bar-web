// A pass that draws a few vertices per instance made in its vertex shader,
// its instances from one buffer of vertex attributes: health bars, icons,
// selection rings, blob shadows, nano streams, shots, effects, minimap dots.
import { type Attribute, InstanceBuffer, instanceArray } from "../backend/instances.ts";
import { makeProgram, type Program } from "../backend/program.ts";
import { applyState, type DrawState } from "../backend/state.ts";

export interface InstancedPassSpec {
  sources: readonly [string, string];
  samplers?: readonly string[];
  attributes: readonly Attribute[];
  /** Floats an instance takes in the buffer. */
  floats: number;
  /** Vertices drawn per instance. */
  vertices: number;
  /** Instances the buffer starts with (it grows by itself; default: a few). */
  capacity?: number;
  /** The attributes advance every this many instances drawn (default 1). */
  divisor?: number;
  state: DrawState;
}

export class InstancedPass {
  readonly instances: InstanceBuffer;
  readonly program: Program;
  private readonly gl: WebGL2RenderingContext;
  private readonly spec: InstancedPassSpec;
  private count = 0;
  private readonly vao: WebGLVertexArrayObject;
  // By texture unit: the texture and sampler object each sampler reads (set by bind).
  private readonly textures: (WebGLTexture | null)[];
  private readonly samplerObjects: (WebGLSampler | null)[];

  constructor(gl: WebGL2RenderingContext, spec: InstancedPassSpec) {
    this.gl = gl;
    this.spec = spec;
    this.program = makeProgram(gl, spec.sources, spec.samplers ?? []);
    const stride = spec.floats * 4;
    this.instances = new InstanceBuffer(
      gl,
      spec.capacity === undefined ? undefined : Math.max(1, spec.capacity) * stride,
    );
    this.vao = instanceArray(gl, this.instances.buffer, spec.attributes, stride, spec.divisor ?? 1);
    const units = (spec.samplers ?? []).length;
    this.textures = new Array(units).fill(null);
    this.samplerObjects = new Array(units).fill(null);
  }

  /** Sampler `name` reads `texture` through `sampler` (null: none) from now on. */
  bind(name: string, texture: WebGLTexture, sampler: WebGLSampler | null = null): this {
    const unit = this.program.units[name];
    if (unit === undefined) throw new Error(`no sampler ${name}`);
    this.textures[unit] = texture;
    this.samplerObjects[unit] = sampler;
    return this;
  }

  /** The bytes of the instance buffer. */
  get bytes(): number {
    return this.instances.bytes;
  }

  /** The frame's `count` instances, from the start of `data`. */
  upload(data: Float32Array, count: number): void {
    this.count = count;
    this.instances.write(data, count * this.spec.floats);
  }

  /** Draws `count` instances (default: those uploaded, each `divisor` times), with the textures bound. */
  draw(count = this.count * (this.spec.divisor ?? 1)): void {
    if (count <= 0) return;
    const { gl, program } = this;
    applyState(gl, this.spec.state);
    gl.useProgram(program.program);
    for (let unit = 0; unit < this.textures.length; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[unit] ?? null);
      gl.bindSampler(unit, this.samplerObjects[unit] ?? null);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.spec.vertices, count);
    gl.bindVertexArray(null);
  }

  /** A uniform's location in the pass's program. */
  uniform(name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(this.program.program, name);
  }
}
