// The order lines on WebGL2 (webgpu's passes/orders.ts's counterpart).
import { ORDER_SEGMENTS, type OrderLines, SEGMENT_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { ORDER_FRAGMENT, ORDER_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const ORDER_PROGRAM: ProgramSpec = {
  sources: [ORDER_VERTEX, ORDER_FRAGMENT],
};

export class OrdersGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: SEGMENT_FLOATS,
      vertices: 6,
      capacity: ORDER_SEGMENTS,
      state: STATES.overlayBlended,
    });
  }

  upload(orders: OrderLines): void {
    this.pass.upload(orders.data, orders.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
