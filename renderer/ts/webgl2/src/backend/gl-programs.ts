// A context's programs (passes/programs.ts), made ahead: a page starts them as soon
// as it has the context, while the recording or the engine still loads, and takes
// them when it makes its renderer. Made as the passes need them, each asked how it
// went at once, they would hold up the page's frames one after another.
//
// With KHR_parallel_shader_compile the browser compiles them side by side and says
// when it is done without waiting for it. Without it (Firefox) every question waits,
// so they are made a program a task, with the page's frames in between.
//
// A context lost meanwhile (a phone's page in the background) is asked back, and its
// programs made again.
import { PROGRAMS, type Programs } from "../passes/programs.ts";
import { finishProgram, type Program, type ProgramSpec, startProgram, unmade } from "./program.ts";
import { nextTask } from "./timer.ts";

const ALL: readonly [string, ProgramSpec][] = Object.entries(PROGRAMS);
/** Those made here; what only looks need is made with them (look-programs.ts). */
const SPECS = ALL.filter(([, spec]) => spec.looks !== "only");
const POLL_MS = 8;
/** How long programs that never say they are done are waited for. */
const LINK_LIMIT_MS = 20_000;
/** How long a lost context is waited for. */
const RESTORE_LIMIT_MS = 3000;

export class GlPrograms {
  readonly gl: WebGL2RenderingContext;
  private readonly watching = new AbortController();
  private linking: Promise<WebGLProgram[]>;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.linking = started(gl);
    const { signal } = this.watching;
    // Prevented: the browser gives the context back when it can.
    gl.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault(), { signal });
    gl.canvas.addEventListener("webglcontextrestored", this.onRestored, { signal });
  }

  /** The programs, once made; throws if one failed or the context stays lost. For one renderer. */
  async take(): Promise<Programs> {
    const { gl } = this;
    try {
      await this.linking.catch(() => {});
      await pollSlowly(() => !gl.isContextLost(), RESTORE_LIMIT_MS);
      return finished(gl, await this.linking);
    } finally {
      this.watching.abort();
    }
  }

  private readonly onRestored = (): void => {
    this.linking = started(this.gl);
  };
}

// The programs in SPECS' order, linked or failed. What goes wrong is told to who takes them.
function started(gl: WebGL2RenderingContext): Promise<WebGLProgram[]> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const linking = parallel ? sideBySide(gl, parallel.COMPLETION_STATUS_KHR) : oneByOne(gl);
  linking.catch(() => {});
  return linking;
}

async function sideBySide(gl: WebGL2RenderingContext, completed: number): Promise<WebGLProgram[]> {
  const programs = SPECS.map(([, spec]) => startProgram(gl, spec));
  gl.flush();
  const done = () => programs.every((program) => gl.getProgramParameter(program, completed));
  await pollSlowly(done, LINK_LIMIT_MS);
  return programs;
}

async function oneByOne(gl: WebGL2RenderingContext): Promise<WebGLProgram[]> {
  const programs: WebGLProgram[] = [];
  for (const [, spec] of SPECS) {
    const program = startProgram(gl, spec);
    gl.getProgramParameter(program, gl.LINK_STATUS); // waits for this one
    programs.push(program);
    await nextTask();
  }
  return programs;
}

function finished(gl: WebGL2RenderingContext, programs: readonly WebGLProgram[]): Programs {
  const made: Record<string, Program> = {};
  for (const [name, spec] of ALL) made[name] = unmade(spec);
  SPECS.forEach(([name, spec], i) => {
    made[name] = finishProgram(gl, programs[i] as WebGLProgram, spec);
  });
  return made as Programs;
}

// On a timer, for what takes long: timer.ts's poll asks again in every task.
async function pollSlowly(done: () => boolean, limit: number): Promise<void> {
  const started = performance.now();
  while (!done() && performance.now() - started < limit)
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}
