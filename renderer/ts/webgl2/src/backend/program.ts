// A linked GLSL ES 3.00 program: its uniform blocks bound to fixed bindings
// (the frame's, the ground's, the minimap's) and its samplers to fixed texture
// units, one per sampler in the order given.

/** Uniform block bindings by block name. */
export const BLOCK_BINDINGS: Readonly<Record<string, number>> = { Frame: 0, Ground: 1, Minimap: 2 };

export interface Program {
  program: WebGLProgram;
  /** Texture unit of each sampler, by name. */
  units: Record<string, number>;
}

export function makeProgram(
  gl: WebGL2RenderingContext,
  [vertex, fragment]: readonly [string, string],
  samplers: readonly string[] = [],
): Program {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`link: ${gl.getProgramInfoLog(program)}`);
  for (const [name, binding] of Object.entries(BLOCK_BINDINGS)) {
    const block = gl.getUniformBlockIndex(program, name);
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, binding);
  }
  gl.useProgram(program);
  const units: Record<string, number> = {};
  samplers.forEach((name, unit) => {
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    units[name] = unit;
  });
  return { program, units };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("createShader failed (context lost?)");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(`compile: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

/**
 * Binds `texture` to the program's unit for `sampler`, sampled through
 * `samplerObject` (null: the texture's own parameters, as data textures read
 * with texelFetch need: a float texture with a filtering sampler is incomplete).
 */
export function bindTexture(
  gl: WebGL2RenderingContext,
  program: Program,
  sampler: string,
  texture: WebGLTexture,
  samplerObject: WebGLSampler | null = null,
  target: number = gl.TEXTURE_2D,
): void {
  const unit = program.units[sampler] ?? 0;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, texture);
  gl.bindSampler(unit, samplerObject);
}
