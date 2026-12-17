// The order lines on WebGL2 (webgpu's passes/orders.ts's counterpart).
import { ORDER_SEGMENTS, type OrderLines, SEGMENT_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import { STATES } from "../backend/state.ts";
import { ORDER_FRAGMENT, ORDER_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export class OrdersGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext) {
    this.pass = new InstancedPass(gl, {
      sources: [ORDER_VERTEX, ORDER_FRAGMENT],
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
