// An estimate of the GPU memory a viewer's larger resources take, for
// the page's information view: what the backend counts (models' buffers and
// textures, the ground's textures, the piece transforms) and the canvas's own
// buffers (colour and depth, times the samples). Read only; not exact: the
// map's colour texture and the icon atlas are left out.

export interface GpuMemory {
  total: number;
  parts: [string, number][]; // bytes by part, in a fixed order
}

export interface GpuMemorySources {
  modelBytes: number;
  modelTextureBytes: number;
  groundBytes: number;
  paletteBytes: number;
  frameBufferBytes: number;
  canvas: { width: number; height: number; samples: number };
}

const CANVAS_BYTES_PER_SAMPLE = 8; // RGBA8 colour and a 32-bit depth

export function gpuMemory(s: GpuMemorySources): GpuMemory {
  const { width, height, samples } = s.canvas;
  const parts: [string, number][] = [
    ["models", s.modelBytes],
    ["model textures", s.modelTextureBytes],
    ["ground", s.groundBytes],
    ["piece transforms", s.paletteBytes],
    ["frame buffers", s.frameBufferBytes],
    ["canvas", width * height * CANVAS_BYTES_PER_SAMPLE * Math.max(1, samples)],
  ];
  return { total: parts.reduce((sum, [, n]) => sum + n, 0), parts };
}
