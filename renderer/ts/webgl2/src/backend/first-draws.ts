// The first draw with a program is slow: the browser's graphics process makes the GPU's pipeline
// only then (about 25 ms each on Metal, unless it has it from an earlier visit), however far ahead
// the program was linked, and shows no page meanwhile. Were a frame to draw with many new programs,
// as a replay's first one would, the page would stand still for as long as they all take.
//
// So the programs take turns. A pass whose program had none yet asks for one (mayDraw) and is left
// out of the frame. Each frame lets in the next few that asked, in the order of
// passes/programs.ts, once the GPU has drawn with the last few: one at a time where they are
// slow, twice as many each time where they are not. None waits longer than a second, so that a
// device with slow frames does not go without them for long.
import type { Program } from "./program.ts";

/** A turn done within this (ms) was no wait: about a frame. */
const QUICK_MS = 25;
/** The longest a program waits for its turn (ms). */
export const LONGEST_WAIT_MS = 1000;

/** Whether to draw with `program` now; if not, it has its turn in one of the next frames. */
export function mayDraw(program: Program): boolean {
  if (!program.program) return false;
  if (program.turn === "none") program.turn = "asked";
  return program.turn === "had";
}

export class FirstDraws {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: readonly Program[];
  private readonly askedAt = new Map<Program, number>();
  private size = 1; // programs let in at a time
  private letIn = false; // some were, in this frame
  private since = 0;
  private drawing: WebGLSync | null = null; // done when the GPU has drawn with the last few

  constructor(gl: WebGL2RenderingContext, programs: readonly Program[]) {
    this.gl = gl;
    this.programs = programs;
  }

  /** Whether the last frame left a pass out. */
  get waiting(): boolean {
    return this.programs.some(({ turn }) => turn === "asked");
  }

  /** Before a frame at `now` (ms): lets in the next few programs. */
  begin(now: number): void {
    if (!this.waiting) return; // most frames: nothing is made for them
    const asked = this.programs.filter(({ turn }) => turn === "asked");
    const free = !this.drawing || this.done(this.drawing, now);
    const next = asked.filter((p, i) => (free && i < this.size) || this.waited(p, now));
    if (next.length === 0) return;
    for (const program of next) program.turn = "had";
    this.letIn = true;
    this.since = now;
  }

  /** After a frame was drawn. */
  end(): void {
    if (!this.letIn) return;
    this.letIn = false;
    if (this.drawing) this.gl.deleteSync(this.drawing);
    this.drawing = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  /** Lets every program in at once, for a picture that must have everything. */
  all(): void {
    for (const program of this.programs) program.turn = "had";
  }

  // Whether `program` has waited its longest, counted from the first frame after it asked.
  private waited(program: Program, now: number): boolean {
    const at = this.askedAt.get(program) ?? now;
    this.askedAt.set(program, at);
    return now - at >= LONGEST_WAIT_MS;
  }

  private done(sync: WebGLSync, now: number): boolean {
    const { gl } = this;
    if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(sync);
    this.drawing = null;
    this.size = now - this.since < QUICK_MS ? this.size * 2 : 1;
    return true;
  }
}
