// The programs of the looks (scene's quality.ts Quality.look): those that say `looks` in their
// spec are built a second time with LOOKS defined, which the shaders' look() needs to be anything
// but false (shaders/include/shared.glsl); those that say "only" have no other version. Only once a quality with looks is chosen: the other
// levels neither build nor run any of it. Until one is linked its pass draws with the plain one,
// and each frame takes one over, as a first draw with it holds the page up (first-draws.ts).
import {
  finishProgram,
  type Linked,
  type Program,
  type ProgramSpec,
  startProgram,
} from "./program.ts";

/** A program that has looks, in its two versions. */
interface Pair {
  program: Program;
  spec: ProgramSpec;
  plain: Linked;
  linking: WebGLProgram | null;
  looks: Linked | null;
}

/** A program's spec with LOOKS defined, after the version's line. */
export function withLooks({ sources, samplers }: ProgramSpec): ProgramSpec {
  const define = (source: string) => source.replace("\n", "\n#define LOOKS\n");
  return { sources: [define(sources[0]), define(sources[1])], samplers };
}

export class LookPrograms {
  private readonly gl: WebGL2RenderingContext;
  private readonly pairs: readonly Pair[];
  private readonly completed: number | null; // asks a program whether it is linked, without waiting
  private wanted = false;

  constructor(
    gl: WebGL2RenderingContext,
    specs: Readonly<Record<string, ProgramSpec>>,
    programs: Readonly<Record<string, Program>>,
  ) {
    this.gl = gl;
    this.completed = gl.getExtension("KHR_parallel_shader_compile")?.COMPLETION_STATUS_KHR ?? null;
    this.pairs = Object.entries(specs)
      .filter(([, spec]) => spec.looks)
      .map(([name, spec]) => {
        const program = programs[name] as Program;
        return {
          program,
          spec: withLooks(spec),
          plain: { ...program },
          linking: null,
          looks: null,
        };
      });
  }

  /** Whether a program is still drawn with without the looks that are wanted. */
  get waiting(): boolean {
    return this.wanted && this.pairs.some(without);
  }

  /** Draws with the looks or without them, from the next frames on. */
  want(looks: boolean): void {
    this.wanted = looks;
    if (!looks) for (const { program, plain } of this.pairs) use(program, plain, false);
    else if (this.completed !== null) for (const pair of this.pairs) this.start(pair);
  }

  /** Before a frame: takes the next program over, if it is done. */
  begin(): void {
    if (!this.waiting) return; // most frames
    const next = this.pairs.find((pair) => !pair.program.looks && this.done(pair));
    if (next) this.take(next);
  }

  /** Takes all of them over, for a picture that must have everything: waits for them. */
  all(): void {
    if (this.waiting) for (const pair of this.pairs) this.take(pair);
  }

  private start(pair: Pair): WebGLProgram {
    pair.linking ??= startProgram(this.gl, pair.spec);
    return pair.linking;
  }

  // Without parallel compiling each question waits: then the first is as good as done.
  private done({ looks, linking }: Pair): boolean {
    if (looks || this.completed === null) return true;
    return linking !== null && this.gl.getProgramParameter(linking, this.completed) === true;
  }

  private take(pair: Pair): void {
    pair.looks ??= finishProgram(this.gl, this.start(pair), pair.spec);
    use(pair.program, pair.looks, true);
  }
}

const without = ({ program }: Pair): boolean => !program.looks; // made once: asked every frame

function use(program: Program, { program: linked, units, uniforms }: Linked, looks: boolean): void {
  Object.assign(program, { program: linked, units, uniforms, looks });
}
