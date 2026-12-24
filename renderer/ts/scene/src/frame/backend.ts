// How the GPU is driven: the interface each backend implements (WebGPU:
// renderer/ts/webgpu; WebGL2: renderer/ts/webgl2). A backend creates its
// resources once for a frame (frame.ts: the heightmap, the piece palette and
// the capacities are fixed), takes the rarely changing resources when they
// arrive (models, the map's textures, icons), uploads what changed in each
// frame, draws it into the canvas or an offscreen target, and reads the canvas
// back for the pixel checks. It knows nothing of the render interface.
//
// Every backend draws class mode (frame.uniforms' mode Classes: each pixel
// says what it is, webgpu's shaders/include/frame.wgsl) exactly as WebGPU does, since
// the page checks read it.

import type { PixelImage } from "../diagnostics/pixel-census.ts";
import type { LevelSink } from "../models/level-loader.ts";
import type { ModelSink, ModelStats } from "../models/model-loader.ts";
import type { GroundTextures } from "../terrain/ground-data.ts";
import type { TextureData } from "../terrain/texture-data.ts";
import type { Quality } from "../viewer/quality.ts";
import type { Frame } from "./frame.ts";

/** What the backend's device supports. */
export interface BackendCaps {
  name: "webgpu" | "webgl2";
  /** Takes BC1-3 textures as they are (else they are decoded to RGBA8 first). */
  bc: boolean;
  /** Takes the phone set's ASTC (LDR 4x4, 8x8) and ETC2 (RGB8, RGBA8) textures. */
  astc: boolean;
  etc2: boolean;
  /** The largest 2D texture side. */
  maxTextureSize: number;
  /** Measures the GPU's own time per frame (timer). */
  timestamps: boolean;
  /** Samples per pixel drawn (4: multisampled). */
  samples: number;
}

/** What a backend is made for: the interface's fixed sizes (its buffers grow with the frame's arrays). */
export interface FrameSizes {
  features: boolean; // the interface has a feature table
  gridCells: number; // of its view grid
}

/** Somewhere to draw other than the canvas (benchmarks: no vsync, nothing presented). */
export interface DrawTarget {
  destroy(): void;
}

/** The GPU's time of each frame drawn while it runs (ms), once read. */
export interface FrameTimer {
  read(): Promise<Float64Array>;
}

/** Why a backend stopped drawing (a lost device or context). */
export interface Lost {
  reason: string;
  message: string;
}

export interface Backend {
  readonly caps: BackendCaps;
  /** Where the model loader puts models. */
  readonly models: ModelSink;
  /** Where the levels of detail of models go (absent: it draws none). */
  readonly levels?: LevelSink;
  readonly modelStats: ModelStats;
  /** Bytes of the buffers that follow the frame's arrays (instances, rings, dots, ...). */
  readonly frameBufferBytes: number;
  /** Bytes of the piece transforms on the GPU, and what was uploaded of them so far. */
  readonly paletteBytes: number;
  readonly paletteUploads: { bytes: number; calls: number };
  /** Bytes of the ground's textures on the GPU; whether they are drawn. */
  readonly groundBytes: number;
  showGround: boolean;
  /** Whether the last frame drawn left something out that one of the next will have. */
  readonly unfinished: boolean;
  /** Called once if the device or context is lost; nothing is drawn after. */
  onLost: ((lost: Lost) => void) | null;

  /** The map's colour stretched over the terrain. */
  setMapTexture(texture: TextureData): void;
  /** The ground's textures beyond the minimap (null: the minimap alone). */
  setGround(ground: GroundTextures | null): void;
  /** One icon's pixels (CELL × CELL RGBA8) into its cell of the atlas. */
  setIconCell(cell: number, pixels: Uint8Array): void;
  /** The ground plates' atlas (overlays/ground-plates.ts). */
  setPlateAtlas(atlas: TextureData): void;
  /** The crater atlases (BAR's decal atlas and its normals, effects/craters.ts). */
  setCraterAtlas(colour: TextureData, normals: TextureData): void;
  /** The quality settings' device parts (samplers' anisotropy). */
  setQuality(quality: Quality): void;
  /** Sets the canvas's size in pixels (a no-op when it has it). */
  resize(width: number, height: number): void;
  /** Uploads what changed in the frame since the last upload. */
  upload(frame: Frame): void;
  /** Draws the frame (uploaded) into the canvas, or into `target`. */
  render(frame: Frame, target?: DrawTarget): void;
  /** Draws the frame (uploaded) into the canvas and reads it back; rejects if that fails. */
  readback(frame: Frame): Promise<PixelImage>;
  /** An offscreen target of the canvas's size. */
  offscreen(): DrawTarget;
  /** Resolves when the GPU has done what was submitted so far. */
  idle(): Promise<void>;
  /** Times the frames rendered from now on until read; null without timestamps. */
  timer(frames: number): FrameTimer | null;
  /** Frees the backend's GPU resources; it draws nothing after. */
  dispose(): void;
}

/** Makes a backend for the frame a builder writes. */
export type BackendFactory = (frame: Frame, sizes: FrameSizes) => Backend;
