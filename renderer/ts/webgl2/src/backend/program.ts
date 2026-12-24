// A linked GLSL ES 3.00 program: its uniform blocks bound to fixed bindings
// (the frame's, the ground's, the minimap's) and its samplers to fixed texture
// units, one per sampler in the order given.

/** Uniform block bindings by block name. */
export const BLOCK_BINDINGS: Readonly<Record<string, number>> = { Frame: 0, Ground: 1, Minimap: 2 };

/** A program linked. */
export interface Linked {
  /** null: only for the looks, and not made yet (mayDraw says no). */
  program: WebGLProgram | null;
  /** Texture unit of each sampler, by name. */
  units: Record<string, number>;
  /** The locations asked for so far (uniformOf). */
  uniforms: Map<string, WebGLUniformLocation | null>;
}

/** What a pass draws with: the version of it linked last (look-programs.ts), so keep no location of it. */
export interface Program extends Linked {
  /** Whether that version has the looks. */
  looks: boolean;
  /** Its turn to be drawn with for the first time (first-draws.ts): not asked for, asked for, had. */
  turn: "none" | "asked" | "had";
}

/** What a pass says of a program it draws with (passes/programs.ts lists them all). */
export interface ProgramSpec {
  /** The vertex and the fragment shader. */
  sources: readonly [string, string];
  samplers?: readonly string[];
  /**
   * Its shaders ask for a look (look(), hazed()): it has a second version for them (look-programs.ts).
   * "only": nothing but looks draws with it, there is no other version.
   */
  looks?: true | "only";
}

/** The programs of a list of specs, by the same names. */
export type Made<Specs> = Record<keyof Specs, Program>;

/** Starts compiling and linking, without asking how it went: asking waits for the end. */
export function startProgram(gl: WebGL2RenderingContext, { sources }: ProgramSpec): WebGLProgram {
  const program = gl.createProgram();
  startShader(gl, program, gl.VERTEX_SHADER, sources[0]);
  startShader(gl, program, gl.FRAGMENT_SHADER, sources[1]);
  gl.linkProgram(program);
  return program;
}

function startShader(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  type: number,
  source: string,
): void {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("createShader failed (context lost?)");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  gl.attachShader(program, shader);
}

/** The program started, ready to draw with; throws with the compiler's or the linker's words. */
export function finishProgram(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  { samplers = [] }: ProgramSpec,
): Program {
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(failure(gl, program));
  for (const [name, binding] of Object.entries(BLOCK_BINDINGS)) {
    const block = gl.getUniformBlockIndex(program, name);
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, binding);
  }
  gl.useProgram(program);
  const units = unitsOf(samplers);
  for (const name of samplers) gl.uniform1i(gl.getUniformLocation(program, name), units[name] ?? 0);
  return { program, units, uniforms: new Map(), looks: false, turn: "none" };
}

function unitsOf(samplers: readonly string[] = []): Record<string, number> {
  return Object.fromEntries(samplers.map((name, unit) => [name, unit]));
}

/** The stand-in for a program that is only for the looks. */
export function unmade({ samplers }: ProgramSpec): Program {
  return {
    program: null,
    units: unitsOf(samplers),
    uniforms: new Map(),
    looks: false,
    turn: "none",
  };
}

/** The location of uniform `name` in the version drawn with now. */
export function uniformOf(
  gl: WebGL2RenderingContext,
  { program, uniforms }: Program,
  name: string,
): WebGLUniformLocation | null {
  const known = uniforms.get(name);
  if (known !== undefined) return known;
  const at = program && gl.getUniformLocation(program, name);
  uniforms.set(name, at);
  return at;
}

function failure(gl: WebGL2RenderingContext, program: WebGLProgram): string {
  const broken = (gl.getAttachedShaders(program) ?? []).find(
    (shader) => !gl.getShaderParameter(shader, gl.COMPILE_STATUS),
  );
  return broken
    ? `compile: ${gl.getShaderInfoLog(broken)}`
    : `link: ${gl.getProgramInfoLog(program)}`;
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
