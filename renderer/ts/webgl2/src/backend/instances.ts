// Instances as vertex attributes (WebGPU reads them from storage buffers by
// instance index): a buffer per kind of instance, written each frame, and the
// attribute layouts that read the renderer's instance arrays as they are.

import { grownSlots, MIN_SLOTS } from "../../../scene/dist/index.js";

/** How a frame's instances reach their buffer (frame-time work). */
export type UploadMode =
  /** bufferSubData into the buffer's storage (may wait for draws still reading it). */
  | "sub"
  /** bufferData: new storage of the frame's size each time (the old one is released when unused). */
  | "orphan";

/** How instances are uploaded (benchmarks may change it). */
export const uploads: { mode: UploadMode } = { mode: "orphan" };

/** One attribute of an instance: its location, its components, and where it starts (bytes). */
export interface Attribute {
  location: number;
  size: 1 | 2 | 3 | 4;
  offset: number;
  /** Read as unsigned integers (vertexAttribIPointer), not floats. */
  integer?: boolean;
}

/** `count` vec4 float attributes from `first` on, one after the other (the common layout). */
export function vec4Attributes(first: number, count: number): Attribute[] {
  return Array.from({ length: count }, (_, k) => ({
    location: first + k,
    size: 4,
    offset: k * 16,
  }));
}

/** Points the bound vertex array's attributes at `buffer`, from instance `firstInstance` on. */
export function pointAttributes(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  attributes: readonly Attribute[],
  stride: number,
  firstInstance = 0,
): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const base = firstInstance * stride;
  for (const { location, size, offset, integer } of attributes) {
    if (integer) gl.vertexAttribIPointer(location, size, gl.UNSIGNED_INT, stride, base + offset);
    else gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, base + offset);
  }
}

/** Enables the attributes as per-instance ones (advancing every `divisor` instances). */
function instanceAttributes(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  attributes: readonly Attribute[],
  stride: number,
  divisor = 1,
): void {
  for (const { location } of attributes) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribDivisor(location, divisor);
  }
  pointAttributes(gl, buffer, attributes, stride);
}

/** A vertex array reading instances from `buffer` (no other vertex data). */
export function instanceArray(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  attributes: readonly Attribute[],
  stride: number,
  divisor = 1,
): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  instanceAttributes(gl, buffer, attributes, stride, divisor);
  gl.bindVertexArray(null);
  return vao;
}

/**
 * A buffer of instances, rewritten from the start each frame. It grows
 * (geometrically, what it holds kept) when a write needs more room than it has;
 * the WebGL buffer stays the same object, so what points at it stays valid.
 */
export class InstanceBuffer {
  readonly buffer: WebGLBuffer;
  /** Bytes written by the uploads so far. */
  uploaded = 0;
  private readonly gl: WebGL2RenderingContext;
  private capacity: number; // bytes

  constructor(gl: WebGL2RenderingContext, bytes = MIN_SLOTS) {
    this.gl = gl;
    this.capacity = Math.max(16, bytes);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
  }

  /** The bytes of storage it has now. */
  get bytes(): number {
    return this.capacity;
  }

  /** Writes data[0, floats) at the start of the buffer (floats, or u32 words). */
  write(data: Float32Array | Uint32Array, floats: number): void {
    if (floats <= 0) return;
    const { gl } = this;
    if (uploads.mode === "orphan") {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, floats);
      this.capacity = floats * 4;
    } else {
      this.reserve(floats * 4);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
    }
    this.uploaded += floats * 4;
  }

  /** Writes data[from, from + floats) at float `to` of the buffer (its storage kept). */
  writeRange(data: Float32Array, from: number, floats: number, to = from): void {
    if (floats <= 0) return;
    const { gl } = this;
    this.reserve((to + floats) * 4);
    gl.bufferSubData(gl.ARRAY_BUFFER, to * 4, data, from, floats);
    this.uploaded += floats * 4;
  }

  // Binds the buffer with room for `bytes`: new storage when it has less, with
  // what it held copied over (through a buffer of its own for the moment).
  private reserve(bytes: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (bytes <= this.capacity) return;
    const held = gl.createBuffer();
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, held);
    gl.bufferData(gl.COPY_WRITE_BUFFER, this.capacity, gl.STREAM_COPY);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.buffer);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.capacity);
    const larger = grownSlots(this.capacity, bytes);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, larger, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.COPY_READ_BUFFER, held);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, this.buffer);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.capacity);
    gl.deleteBuffer(held);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    this.capacity = larger;
  }
}
