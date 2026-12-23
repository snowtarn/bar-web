// The minimap on WebGL2 (webgpu's passes/minimap.ts's counterpart), drawn last,
// scissored to its rectangle: the map's picture with the water and the fog (two
// triangles), the page's shapes, a square per unit (instanced from the frame's dots), the
// camera's outline (four thin quads). Not drawn in class mode.
import {
  DOT_FLOATS,
  MINIMAP_UNIFORM_FLOATS,
  type Minimap,
  type MinimapShapes,
  ORDER_SEGMENTS,
  type OrderLines,
  SEGMENT_FLOATS,
  SHAPE_FLOATS,
} from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import { vec4Attributes } from "../backend/instances.ts";
import { bindTexture, type Made, type Program, type ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { applyState, STATES } from "../backend/state.ts";
import {
  DOT_FRAGMENT,
  DOT_VERTEX,
  LINE_FRAGMENT,
  LINE_VERTEX,
  MAP_FRAGMENT,
  MAP_VERTEX,
  ORDER_LINE_FRAGMENT,
  ORDER_LINE_VERTEX,
  SHAPE_FRAGMENT,
  SHAPE_VERTEX,
} from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

const MINIMAP_BINDING = 2; // backend/program.ts BLOCK_BINDINGS

/** WebGPU's scissor's y (from the top, of a rectangle `h` high) as GL's (from the bottom). */
export function glScissorY(y: number, h: number, canvasHeight: number): number {
  return canvasHeight - y - h;
}

/** What the minimap reads of the others. */
export interface MinimapInputs {
  mapTexture: WebGLTexture;
  heights: WebGLTexture; // the heightmap (R32F, passes/terrain.ts)
  fogField: WebGLTexture;
  teams: WebGLTexture;
  samplers: GlSamplers;
}

export const MINIMAP_PROGRAMS = {
  minimapMap: {
    sources: [MAP_VERTEX, MAP_FRAGMENT],
    samplers: ["mapTexture", "heights", "fogField"],
  },
  minimapLine: { sources: [LINE_VERTEX, LINE_FRAGMENT] },
  minimapDots: { sources: [DOT_VERTEX, DOT_FRAGMENT], samplers: ["teams"] },
  minimapShapes: { sources: [SHAPE_VERTEX, SHAPE_FRAGMENT] },
  minimapOrders: { sources: [ORDER_LINE_VERTEX, ORDER_LINE_FRAGMENT] },
} satisfies Record<string, ProgramSpec>;

export class MinimapGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly uniforms: WebGLBuffer;
  private readonly map: Program;
  private readonly line: Program;
  private readonly dots: InstancedPass;
  private readonly orders: InstancedPass;
  private readonly shapes: InstancedPass;
  private dotsVersion = -1; // of the dots uploaded

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof MINIMAP_PROGRAMS>) {
    this.gl = gl;
    this.uniforms = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniforms);
    gl.bufferData(gl.UNIFORM_BUFFER, MINIMAP_UNIFORM_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.map = programs.minimapMap;
    this.line = programs.minimapLine;
    this.dots = new InstancedPass(gl, programs.minimapDots, {
      attributes: vec4Attributes(0, 1),
      floats: DOT_FLOATS,
      vertices: 6,
      state: STATES.overlay,
    });
    this.shapes = new InstancedPass(gl, programs.minimapShapes, {
      attributes: vec4Attributes(0, 4),
      floats: SHAPE_FLOATS,
      vertices: 6,
      state: STATES.overlayBlended,
    });
    this.orders = new InstancedPass(gl, programs.minimapOrders, {
      attributes: vec4Attributes(0, 3),
      floats: SEGMENT_FLOATS,
      vertices: 6,
      capacity: ORDER_SEGMENTS,
      state: STATES.overlayBlended,
    });
  }

  get instanceBytes(): number {
    return this.dots.bytes + this.orders.bytes + this.shapes.bytes;
  }

  upload(minimap: Minimap, orders: OrderLines, shapes: MinimapShapes): void {
    if (!minimap.visible) return;
    this.shapes.upload(shapes.data, shapes.count);
    this.orders.upload(orders.data, orders.count);
    const { gl } = this;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uniforms);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, minimap.uniforms);
    if (minimap.dotsVersion === this.dotsVersion) return;
    this.dotsVersion = minimap.dotsVersion;
    this.dots.upload(minimap.dots, minimap.count);
  }

  /** Draws the minimap (if shown) into a target `height` pixels high; leaves the scissor off. */
  draw(minimap: Minimap, inputs: MinimapInputs, height: number): void {
    if (!minimap.visible || !mayDraw(this.map)) return;
    const { gl } = this;
    gl.enable(gl.SCISSOR_TEST);
    const [x, y, w, h] = minimap.scissor as unknown as [number, number, number, number];
    gl.scissor(x, glScissorY(y, h, height), w, h);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, MINIMAP_BINDING, this.uniforms);
    applyState(gl, STATES.overlay);
    gl.useProgram(this.map.program);
    bindTexture(gl, this.map, "mapTexture", inputs.mapTexture, inputs.samplers.map);
    bindTexture(gl, this.map, "heights", inputs.heights);
    bindTexture(gl, this.map, "fogField", inputs.fogField);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.shapes.draw();
    this.dots.bind("teams", inputs.teams).draw();
    this.orders.draw();
    if (mayDraw(this.line)) this.drawOutline();
    gl.disable(gl.SCISSOR_TEST);
  }

  private drawOutline(): void {
    const { gl } = this;
    applyState(gl, STATES.overlayBlended);
    gl.useProgram(this.line.program);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 4);
  }
}
