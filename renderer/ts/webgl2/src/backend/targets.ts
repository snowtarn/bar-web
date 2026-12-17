// Where a WebGL2 frame is drawn: the canvas (the default framebuffer), an
// offscreen framebuffer of its size (benchmarks), and with multisampling a
// multisampled framebuffer drawn into first and resolved into either by a blit.
import type { DrawTarget } from "../../../scene/dist/index.js";

export class GlFramebuffer implements DrawTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
  readonly samples: number;
  private readonly gl: WebGL2RenderingContext;
  private readonly buffers: WebGLRenderbuffer[];

  constructor(gl: WebGL2RenderingContext, width: number, height: number, samples = 1) {
    this.gl = gl;
    this.width = width;
    this.height = height;
    this.samples = samples;
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    const colour = this.renderbuffer(gl.RGBA8);
    const depth = this.renderbuffer(gl.DEPTH_COMPONENT24);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.buffers = [colour, depth];
  }

  /** Bytes its buffers take (4 a sample of colour, 4 of depth). */
  get bytes(): number {
    return this.width * this.height * this.samples * 8;
  }

  destroy(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    for (const b of this.buffers) this.gl.deleteRenderbuffer(b);
  }

  private renderbuffer(format: number): WebGLRenderbuffer {
    const { gl } = this;
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    if (this.samples > 1)
      gl.renderbufferStorageMultisample(
        gl.RENDERBUFFER,
        this.samples,
        format,
        this.width,
        this.height,
      );
    else gl.renderbufferStorage(gl.RENDERBUFFER, format, this.width, this.height);
    return buffer;
  }
}

/** The samples a context can draw with, of those asked for (1: none). */
export function samplesFor(gl: WebGL2RenderingContext, asked: number): number {
  if (asked <= 1) return 1;
  return Math.min(asked, gl.getParameter(gl.MAX_SAMPLES) as number);
}

/**
 * A multisampled framebuffer of the size drawn into, made again when that
 * changes. A blit out of a multisampled buffer needs the same format on both
 * sides, and the canvas's (no alpha) is not RGBA8: into the canvas it resolves
 * through a single-sampled RGBA8 framebuffer, which may then be blitted on.
 */
export class Multisampled {
  private readonly gl: WebGL2RenderingContext;
  private readonly samples: number;
  private target: GlFramebuffer | null = null;
  private resolved: GlFramebuffer | null = null;

  constructor(gl: WebGL2RenderingContext, samples: number) {
    this.gl = gl;
    this.samples = samples;
  }

  /** The framebuffer to draw into for a picture of this size. */
  of(width: number, height: number): GlFramebuffer {
    const t = this.target;
    if (t && t.width === width && t.height === height) return t;
    this.destroy();
    this.target = new GlFramebuffer(this.gl, width, height, this.samples);
    this.resolved = new GlFramebuffer(this.gl, width, height);
    return this.target;
  }

  /** Bytes it takes now. */
  get bytes(): number {
    return (this.target?.bytes ?? 0) + (this.resolved?.bytes ?? 0);
  }

  /** Resolves what was drawn into `into` (null: the canvas). */
  resolve(into: WebGLFramebuffer | null): void {
    const { gl, target, resolved } = this;
    if (!target || !resolved) return;
    const direct = into !== null;
    this.blit(target.framebuffer, direct ? into : resolved.framebuffer, target);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    if (!direct) this.blit(resolved.framebuffer, null, target);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  destroy(): void {
    this.target?.destroy();
    this.resolved?.destroy();
    this.target = null;
    this.resolved = null;
  }

  private blit(from: WebGLFramebuffer, to: WebGLFramebuffer | null, size: GlFramebuffer): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    const [w, h] = [size.width, size.height];
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
}
