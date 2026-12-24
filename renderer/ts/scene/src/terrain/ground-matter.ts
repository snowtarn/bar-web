// What ground is made of, as textures made by calculation (webgpu's shaders/include/ground-matter.wgsl,
// a look being tried out): sand in ripples, gravel, grass, rock in ledges, snow and bare earth. Each repeats
// seamlessly. A texel holds the slope along x and z (0.5: flat), the height, and how far it stands
// above or below its surroundings (0.5: level with them); the map gives the colour.
import type { TextureData, TextureLevelData } from "./texture-data.ts";

/** The layers, in the order the shader names them. */
export const MATTERS = ["sand", "gravel", "grass", "rock", "snow", "earth"] as const;
export type Matter = (typeof MATTERS)[number];

/** A layer's side in texels. */
export const MATTER_SIZE = 512;
/** The slope that a texel's full scale stands for. */
export const MATTER_SLOPE = 1.5;
/** Each layer's slope, root mean square: how rough it is. */
const ROUGHNESS: Record<Matter, number> = {
  sand: 0.2,
  gravel: 0.3,
  grass: 0.34,
  rock: 0.32,
  snow: 0.09,
  earth: 0.24,
};
/** Texels around a point that count as its surroundings. */
const AROUND = 6;

/** A hash of a lattice point to 0..1, the same on every machine. */
function lattice(seed: number, x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

const wrap = (i: number, n: number): number => ((i % n) + n) % n;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Noise that repeats every unit, 0..1: `across` hills along u, `down` along v. */
function noise(seed: number, across: number, down: number, u: number, v: number): number {
  const [x, y] = [u * across, v * down];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [s, t] = [smooth(0, 1, x - i), smooth(0, 1, y - j)];
  const at = (dx: number, dy: number) => lattice(seed, wrap(i + dx, across), wrap(j + dy, down));
  return mix(mix(at(0, 0), at(1, 0), s), mix(at(0, 1), at(1, 1), s), t);
}

/** Octaves of noise, each half as large and half as strong as the one before, 0..1. */
function octaves(seed: number, cells: number, count: number, u: number, v: number): number {
  let [sum, most] = [0, 0];
  for (let k = 0; k < count; k++) {
    const strength = 0.5 ** k;
    sum += strength * noise(seed + k, cells << k, cells << k, u, v);
    most += strength;
  }
  return sum / most;
}

/** Points scattered one a cell over a layer: across, down (in cells) and a number of their own. */
interface Scatter {
  cells: number;
  points: Float32Array;
}

function scatter(seed: number, cells: number): Scatter {
  const points = new Float32Array(cells * cells * 3);
  for (let i = 0; i < cells * cells; i++) {
    const [x, y] = [i % cells, Math.floor(i / cells)];
    points[3 * i] = x + 0.15 + 0.7 * lattice(seed, x, y);
    points[3 * i + 1] = y + 0.15 + 0.7 * lattice(seed + 1, x, y);
    points[3 * i + 2] = lattice(seed + 2, x, y);
  }
  return { cells, points };
}

/** Where the nearest point is, its number, and how much further off the next one is (in cells). */
const found = { dx: 0, dy: 0, dice: 0, border: 0 };

function nearest({ cells, points }: Scatter, u: number, v: number): typeof found {
  const [x, y] = [u * cells, v * cells];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  let [first, second] = [9, 9];
  for (let k = 0; k < 9; k++) {
    const [ci, cj] = [i - 1 + (k % 3), j - 1 + Math.floor(k / 3)];
    const [wi, wj] = [wrap(ci, cells), wrap(cj, cells)];
    const at = 3 * (wj * cells + wi);
    const dx = (points[at] as number) + ci - wi - x;
    const dy = (points[at + 1] as number) + cj - wj - y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < first) {
      second = first;
      first = distance;
      found.dx = dx;
      found.dy = dy;
      found.dice = points[at + 2] as number;
    } else if (distance < second) second = distance;
  }
  found.border = second - first;
  return found;
}

type Surface = (u: number, v: number) => number;

/** Wind ripples, their lee side steeper, that bend, run together and fade out in places. */
const sand: Surface = (u, v) => {
  const bend = 3.4 * octaves(11, 4, 3, u, v);
  const turn = 2 * Math.PI * (17 * v + bend);
  const ripple = Math.sin(turn + 0.7 * Math.sin(turn));
  const shown = mix(0.12, 1, smooth(0.35, 0.65, octaves(17, 4, 2, u, v)));
  return 0.5 * ripple * shown + 0.3 * octaves(23, 64, 2, u, v) + 0.9 * octaves(29, 5, 2, u, v);
};

/** Rock worn into ledges: steps of a bent surface, rough on top, their edges broken. */
const rock: Surface = (u, v) => {
  const [x, y] = [u + 0.09 * octaves(51, 4, 4, u, v), v + 0.09 * octaves(53, 4, 4, u, v)];
  const rise = 9 * octaves(61, 3, 5, x, y);
  const ledge = Math.floor(rise) + smooth(0.62, 1, rise - Math.floor(rise));
  const ridge = 1 - Math.abs(2 * octaves(67, 9, 4, x, y) - 1);
  return 0.5 * ledge + 1.1 * ridge + 0.9 * octaves(73, 22, 4, u, v);
};

const CLODS = scatter(131, 23);

/** Bare earth: low lumps and grit, and dried cracks in places. */
const earth: Surface = (u, v) => {
  const [x, y] = [u + 0.03 * octaves(133, 9, 3, u, v), v + 0.03 * octaves(135, 9, 3, u, v)];
  const dry = smooth(0.5, 0.72, octaves(137, 4, 2, u, v)); // where it has cracked
  const crack = 1 - smooth(0, 0.14, nearest(CLODS, x, y).border);
  const lumps = octaves(139, 5, 4, x, y);
  return 2.6 * lumps + 0.35 * octaves(141, 70, 2, u, v) - 0.3 * dry * crack;
};

/** Snow in soft drifts, combed by the wind into long low streaks. */
const snow: Surface = (u, v) => {
  const bent = v + 0.12 * octaves(83, 3, 3, u, v);
  const streaks = 0.65 * noise(87, 5, 21, u, bent) + 0.35 * noise(89, 11, 47, u, bent);
  return 2.2 * octaves(93, 4, 3, u, v) + 0.2 * streaks + 0.05 * octaves(91, 61, 2, u, v);
};

function field(surface: Surface, size: number): Float32Array {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) heights[y * size + x] = surface(x / size, y / size);
  return heights;
}

/** The sides a stone is cut by: where each faces and how far out it lies (of the radius). */
function sides(die: (n: number) => number): { x: number; y: number; out: number }[] {
  return Array.from({ length: 6 }, (_, k) => {
    const angle = ((k + 0.7 * die(10 + k)) * Math.PI) / 3;
    return { x: Math.cos(angle), y: Math.sin(angle), out: 0.55 + 0.4 * die(20 + k) };
  });
}

/** Stones up to `radius` texels lie on `heights`, each cut by sides of its own, its top flat. */
function strew(heights: Float32Array, size: number, seed: number, count: number, radius: number) {
  for (let k = 0; k < count; k++) {
    const die = (n: number) => lattice(seed, k, n);
    const cuts = sides(die);
    const own = radius * (0.45 + 0.55 * die(2) ** 2);
    const [cx, cy] = [Math.floor(die(0) * size), Math.floor(die(1) * size)];
    const [tiltX, tiltY] = [die(3) - 0.5, die(4) - 0.5];
    const reach = Math.ceil(own);
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
        const [x, y] = [dx / own, dy / own];
        const inside = Math.min(...cuts.map((cut) => cut.out - x * cut.x - y * cut.y));
        if (inside <= 0) continue;
        const at = wrap(cy + dy, size) * size + wrap(cx + dx, size);
        const height = 0.09 * own * (smooth(0, 0.4, inside) + 0.5 * (x * tiltX + y * tiltY));
        heights[at] = Math.max(heights[at] as number, height);
      }
  }
}

/** Pebbles of three sizes on coarse grit. */
function gravel(size: number): Float32Array {
  const heights = new Float32Array(size * size);
  const texel = size / 512;
  strew(heights, size, 41, 90, 13 * texel);
  strew(heights, size, 43, 900, 7.5 * texel);
  strew(heights, size, 47, 5200, 4 * texel);
  const grit = field(
    (u, v) => 0.2 * octaves(37, 48, 3, u, v) + 0.25 * octaves(39, 6, 2, u, v),
    size,
  );
  return softened(
    heights.map((height, i) => height + (grit[i] as number)),
    size,
  );
}

/** Grass as blades that lie over each other, in tufts that lean one way each. */
function grass(size: number): Float32Array {
  const heights = field((u, v) => 0.5 * octaves(101, 9, 2, u, v), size);
  const blades = Math.round((size * size) / 22);
  for (let b = 0; b < blades; b++) {
    const [u, v] = [lattice(103, b, 0), lattice(103, b, 1)];
    const tuft = octaves(107, 9, 2, u, v);
    const lean = 9 * noise(109, 7, 7, u, v) + 1.8 * (lattice(103, b, 2) - 0.5);
    const length = (size / 512) * (7 + 13 * tuft + 6 * lattice(103, b, 3));
    const lift = 0.35 + 0.9 * tuft * lattice(103, b, 4) + 0.3 * tuft;
    for (let k = 0; k < length; k++) {
      const x = wrap(Math.round(u * size + k * Math.cos(lean)), size);
      const y = wrap(Math.round(v * size + k * Math.sin(lean)), size);
      const height = lift * Math.sin((Math.PI * (k + 2)) / (length + 4));
      heights[y * size + x] = Math.max(heights[y * size + x] as number, height + 0.4 * tuft);
    }
  }
  return softened(heights, size);
}

/** Each texel with a share of its four neighbours. */
function softened(h: Float32Array, size: number): Float32Array {
  const at = (x: number, y: number) => h[wrap(y, size) * size + wrap(x, size)] as number;
  return h.map((height, i) => {
    const [x, y] = [i % size, Math.floor(i / size)];
    return 0.5 * height + 0.125 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1));
  });
}

const HEIGHTS: Record<Matter, (size: number) => Float32Array> = {
  sand: (size) => field(sand, size),
  gravel,
  grass,
  rock: (size) => field(rock, size),
  snow: (size) => field(snow, size),
  earth: (size) => field(earth, size),
};

/** The mean over `2 reach + 1` texels each way, along x or y. */
function averaged(h: Float32Array, size: number, reach: number, along: "x" | "y"): Float32Array {
  const out = new Float32Array(h.length);
  const index = (line: number, i: number) =>
    along === "x" ? line * size + wrap(i, size) : wrap(i, size) * size + line;
  for (let line = 0; line < size; line++) {
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += h[index(line, i)] as number;
    for (let i = 0; i < size; i++) {
      out[index(line, i)] = sum / (2 * reach + 1);
      sum += (h[index(line, i + reach + 1)] as number) - (h[index(line, i - reach)] as number);
    }
  }
  return out;
}

const spreadOf = (values: Float32Array): { mean: number; deviation: number } => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const squares = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return { mean, deviation: Math.sqrt(squares) || 1 };
};

const byte = (value: number): number => Math.round(255 * Math.min(Math.max(value, 0), 1));

/** The texels of heights: slopes of `roughness`, height and standing-out within 0..1 around a half. */
function encode(h: Float32Array, size: number, roughness: number): Uint8Array {
  const around = averaged(averaged(h, size, AROUND, "x"), size, AROUND, "y");
  const out = h.map((height, i) => height - (around[i] as number));
  const [low, above] = [spreadOf(h), spreadOf(out)];
  const at = (x: number, y: number) => h[wrap(y, size) * size + wrap(x, size)] as number;
  const slopes = new Float32Array(size * size * 2);
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [i % size, Math.floor(i / size)];
    slopes[2 * i] = at(x + 1, y) - at(x - 1, y);
    slopes[2 * i + 1] = at(x, y + 1) - at(x, y - 1);
  }
  const scale = roughness / (spreadOf(slopes).deviation * MATTER_SLOPE);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[4 * i] = byte(0.5 + 0.5 * scale * (slopes[2 * i] as number));
    data[4 * i + 1] = byte(0.5 + 0.5 * scale * (slopes[2 * i + 1] as number));
    data[4 * i + 2] = byte(0.5 + (0.2 * ((h[i] as number) - low.mean)) / low.deviation);
    data[4 * i + 3] = byte(
      0.5 + (0.75 * roughness * ((out[i] as number) - above.mean)) / above.deviation,
    );
  }
  return data;
}

/** The next level: each texel the mean of four. */
function halved(data: Uint8Array, size: number): Uint8Array {
  const half = size / 2;
  const out = new Uint8Array(half * half * 4);
  for (let i = 0; i < out.length; i++) {
    const texel = i >> 2;
    const at = (2 * Math.floor(texel / half) * size + 2 * (texel % half)) * 4 + (i & 3);
    const [a, b] = [data[at] as number, data[at + 4] as number];
    const [c, d] = [data[at + size * 4] as number, data[at + size * 4 + 4] as number];
    out[i] = Math.round((a + b + c + d) / 4);
  }
  return out;
}

/** One layer with every mip level down to one texel: far off it turns flat by itself. */
export function matterTexture(matter: Matter, size: number = MATTER_SIZE): TextureData {
  let data = encode(HEIGHTS[matter](size), size, ROUGHNESS[matter]);
  const levels: TextureLevelData[] = [];
  for (let side = size; ; side /= 2) {
    levels.push({ width: side, height: side, data, bytesPerRow: side * 4, rowsPerImage: side });
    if (side === 1) return { format: "rgba8unorm", levels };
    data = halved(data, side);
  }
}
