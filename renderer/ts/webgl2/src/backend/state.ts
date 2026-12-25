// The fixed-function state of each WebGPU pipeline (webgpu's passes/frame-passes.ts and the passes'
// pipeline functions) as data: blending, depth test and write, culling. A
// pass applies its state before it draws (GL keeps state between draws;
// WebGPU's pipelines carry it).

// GL enums as numbers, so that the states are plain data (and testable without a context).
const GL = {
  ZERO: 0,
  ONE: 1,
  SRC_COLOR: 0x300,
  SRC_ALPHA: 0x302,
  ONE_MINUS_SRC_ALPHA: 0x303,
  DST_COLOR: 0x306,
  LESS: 0x201,
  LEQUAL: 0x203,
  ALWAYS: 0x207,
} as const;

/** Blend factors: colour source, destination, then alpha source, destination; null: no blending. */
type BlendFactors = readonly [number, number, number, number] | null;

export interface DrawState {
  blend: BlendFactors;
  depthFunc: number;
  depthWrite: boolean;
  cullBack: boolean;
}

const ALPHA: BlendFactors = [GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.ONE, GL.ONE_MINUS_SRC_ALPHA];
// Premultiplied colour: glow (alpha 0: added to what is behind), water.
const PREMULTIPLIED: BlendFactors = [
  GL.ONE,
  GL.ONE_MINUS_SRC_ALPHA,
  GL.ONE,
  GL.ONE_MINUS_SRC_ALPHA,
];
// Black blended over what is under it, the alpha left as it is.
const DARKEN: BlendFactors = [GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.ZERO, GL.ONE];
// Glow plus the ground scaled by the alpha written, the alpha left as it is.
const SCALE_GROUND: BlendFactors = [GL.ONE, GL.SRC_ALPHA, GL.ZERO, GL.ONE];

// Twice the product of the colour and the ground's: 0.5 leaves the ground as it is.
const SCALED: BlendFactors = [GL.DST_COLOR, GL.SRC_COLOR, GL.ZERO, GL.ONE];

// Everything added up.
const SUM: BlendFactors = [GL.ONE, GL.ONE, GL.ONE, GL.ONE];

/** The states the passes draw with (the WebGPU pipeline each mirrors in brackets). */
export const STATES = {
  /** Terrain, boxes, markers, feature shapes (webgpu's passes/frame-passes.ts pipeline, not blended). */
  opaque: { blend: null, depthFunc: GL.LESS, depthWrite: true, cullBack: false },
  /** The sky where nothing is drawn (webgpu's passes/sky.ts). */
  sky: { blend: null, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: false },
  /** Models: back faces culled (modelPipeline). */
  models: { blend: null, depthFunc: GL.LESS, depthWrite: true, cullBack: true },
  /** Models whose depth is there already (ModelsGl.drawDepths). */
  modelsInFront: { blend: null, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: true },
  /** Buildings being placed: models blended over the picture (GHOST_BLEND). */
  ghosts: { blend: DARKEN, depthFunc: GL.LESS, depthWrite: true, cullBack: true },
  /** Water (webgpu's passes/frame-passes.ts premultipliedPipeline). */
  water: { blend: PREMULTIPLIED, depthFunc: GL.LESS, depthWrite: false, cullBack: false },
  /** Shots, effects, nano streams (premultipliedPipeline, buildPipeline). */
  glow: { blend: PREMULTIPLIED, depthFunc: GL.LESS, depthWrite: false, cullBack: false },
  /** Selection rings (ringPipeline). */
  rings: { blend: ALPHA, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: false },
  /** Shadow shapes (webgpu's passes/shadow-shapes.ts). */
  shadows: { blend: DARKEN, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: false },
  /** Scorch marks: glow plus the ground scaled by the alpha written (crater.frag). */
  craters: { blend: SCALE_GROUND, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: false },
  /** Soil at walls, tracks (webgpu's passes/ground-contacts.ts SCALED). */
  scaled: { blend: SCALED, depthFunc: GL.LEQUAL, depthWrite: false, cullBack: false },
  /** The light map's lights (webgpu's passes/light-map.ts). */
  lights: { blend: SUM, depthFunc: GL.ALWAYS, depthWrite: false, cullBack: false },
  /** Health bars (overlayPipeline). */
  overlay: { blend: null, depthFunc: GL.ALWAYS, depthWrite: false, cullBack: false },
  /** Icons, the minimap's outline (iconPipeline, minimap's blended pipeline). */
  overlayBlended: { blend: ALPHA, depthFunc: GL.ALWAYS, depthWrite: false, cullBack: false },
} as const satisfies Record<string, DrawState>;

/** Sets `state` on the context. */
export function applyState(gl: WebGL2RenderingContext, state: DrawState): void {
  if (state.blend) {
    gl.enable(gl.BLEND);
    const [srcRgb, dstRgb, srcAlpha, dstAlpha] = state.blend;
    gl.blendFuncSeparate(srcRgb, dstRgb, srcAlpha, dstAlpha);
  } else gl.disable(gl.BLEND);
  gl.depthFunc(state.depthFunc);
  gl.depthMask(state.depthWrite);
  if (state.cullBack) {
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
  } else gl.disable(gl.CULL_FACE);
}
