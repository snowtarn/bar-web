// What frames read back from the GPU show. A frame drawn in class mode (see
// webgpu's shaders/include/frame.wgsl) says per pixel what was drawn there (red: class, green: team); a
// frame drawn normally from the same camera gives the colours of those pixels.
// Model pixels also say how much of them is team colour (blue: the texture's
// team colour mask, 0..255).

export interface PixelImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  bytesPerRow: number;
  bgra: boolean; // channel order of the texture format
}

export const PixelClass = {
  Sky: 0,
  Terrain: 1,
  Water: 2,
  Unit: 3,
  Marker: 4,
  Model: 5,
  Shot: 6, // projectiles
  Effect: 7, // explosions, beams, muzzle flashes
  Bar: 8, // health bars
  Feature: 9, // wrecks, rocks, trees
  Icon: 10, // a unit drawn as its icon, or the icon over its model
  Build: 11, // a builder's nano stream
  Selection: 12, // a selected unit's ring on the ground
  Order: 13, // a selected unit's order line or mark
} as const;

export interface Census {
  pixels: number;
  sky: number;
  terrain: number;
  water: number;
  units: number; // unit boxes
  markers: number; // screen-space markers
  models: number; // unit models
  shots: number; // projectiles
  effects: number; // explosions, beams, muzzle flashes
  bars: number; // health bars
  features: number; // wrecks, rocks, trees
  icons: number; // units drawn as icons (also counted by team as units and markers)
  builds: number; // nano streams
  other: number;
  unitsByTeam: Record<number, number>; // box, model and marker pixels per team
  markersByTeam: Record<number, number>;
  modelsByTeam: Record<number, number>;
}

type Rgb = [number, number, number];

// Calls visit(byte offset, r, g, b) for every pixel.
function eachPixel(
  image: PixelImage,
  visit: (at: number, r: number, g: number, b: number) => void,
) {
  const [ri, bi] = image.bgra ? [2, 0] : [0, 2];
  const { bytes } = image;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const at = y * image.bytesPerRow + x * 4;
      visit(at, bytes[at + ri], bytes[at + 1], bytes[at + bi]);
    }
  }
}

function count(into: Record<number, number>, key: number): void {
  into[key] = (into[key] ?? 0) + 1;
}

// Counts the classes of a class-mode frame.
export function census(classes: PixelImage): Census {
  const result: Census = {
    pixels: 0,
    sky: 0,
    terrain: 0,
    water: 0,
    units: 0,
    markers: 0,
    models: 0,
    shots: 0,
    effects: 0,
    bars: 0,
    features: 0,
    icons: 0,
    builds: 0,
    other: 0,
    unitsByTeam: {},
    markersByTeam: {},
    modelsByTeam: {},
  };
  eachPixel(classes, (_, pixelClass, team) => {
    result.pixels++;
    if (pixelClass === PixelClass.Sky) result.sky++;
    else if (pixelClass === PixelClass.Terrain) result.terrain++;
    else if (pixelClass === PixelClass.Water) result.water++;
    else if (pixelClass >= PixelClass.Unit && pixelClass <= PixelClass.Model) {
      countUnit(result, pixelClass, team);
      count(result.unitsByTeam, team);
    } else if (pixelClass === PixelClass.Shot) result.shots++;
    else if (pixelClass === PixelClass.Effect) result.effects++;
    else if (pixelClass === PixelClass.Bar) result.bars++;
    else if (pixelClass === PixelClass.Feature) result.features++;
    else if (pixelClass === PixelClass.Icon) {
      // a far unit's icon stands for the unit, as a marker did
      result.icons++;
      count(result.unitsByTeam, team);
      count(result.markersByTeam, team);
    } else if (pixelClass === PixelClass.Build) result.builds++;
    else result.other++;
  });
  return result;
}

function countUnit(result: Census, pixelClass: number, team: number): void {
  if (pixelClass === PixelClass.Unit) result.units++;
  else if (pixelClass === PixelClass.Marker) {
    result.markers++;
    count(result.markersByTeam, team);
  } else {
    result.models++;
    count(result.modelsByTeam, team);
  }
}

// Visits the pixels of `colour` whose class (and team, if given) in `classes` matches.
function eachOfClass(
  classes: PixelImage,
  colour: PixelImage,
  pixelClass: number | readonly number[],
  team: number | null,
  visit: (rgb: Rgb) => void,
): void {
  const wanted = typeof pixelClass === "number" ? [pixelClass] : pixelClass;
  const [ri, bi] = colour.bgra ? [2, 0] : [0, 2];
  eachPixel(classes, (at, c, t) => {
    if (!wanted.includes(c) || (team !== null && t !== team)) return;
    const b = colour.bytes;
    visit([b[at + ri], b[at + 1], b[at + bi]]);
  });
}

// How much two frames' model pixels with a mask in [minMask, maxMask] overlap:
// shared pixels over pixels in either (1: the same pixels), and how many each has.
// Pixels where either frame shows a model pixel with a mask in `ignore` (a part
// that moved, and may cover or uncover these) are left out.
export function maskOverlap(
  a: PixelImage,
  b: PixelImage,
  minMask: number,
  maxMask: number,
  ignore: readonly [number, number] | null = null,
): { overlap: number; a: number; b: number } {
  const size = a.height * a.bytesPerRow;
  const inA = new Uint8Array(size);
  const inB = new Uint8Array(size);
  const ignored = new Uint8Array(size);
  const sort = (image: PixelImage, into: Uint8Array) =>
    eachPixel(image, (at, c, _, mask) => {
      if (c !== PixelClass.Model) return;
      if (mask >= minMask && mask <= maxMask) into[at] = 1;
      if (ignore && mask >= ignore[0] && mask <= ignore[1]) ignored[at] = 1;
    });
  sort(a, inA);
  sort(b, inB);
  let [countA, countB, both] = [0, 0, 0];
  for (let at = 0; at < size; at++) {
    if (ignored[at]) continue;
    countA += inA[at] as number;
    countB += inB[at] as number;
    both += (inA[at] as number) & (inB[at] as number);
  }
  const either = countA + countB - both;
  return { overlap: either === 0 ? 1 : both / either, a: countA, b: countB };
}

// Where a class's pixels are: how many, and their centre (pixels from the top left).
export function classCentre(
  classes: PixelImage,
  pixelClass: number,
): { pixels: number; x: number; y: number } {
  const { pixels, x, y } = classExtent(classes, pixelClass);
  return { pixels, x, y };
}

// Where the pixels of a class are: how many, their centre and their
// bounding box (pixels from the top left; NaN when there are none). With
// `region` only pixels inside it count (x0, y0, x1, y1, exclusive ends).
export function classExtent(
  classes: PixelImage,
  pixelClass: number,
  region: readonly [number, number, number, number] = [0, 0, Infinity, Infinity],
): {
  pixels: number;
  x: number;
  y: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let [n, sx, sy] = [0, 0, 0];
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  eachPixel(classes, (at, c) => {
    if (c !== pixelClass) return;
    const x = (at % classes.bytesPerRow) / 4;
    const y = Math.floor(at / classes.bytesPerRow);
    if (x < region[0] || y < region[1] || x >= region[2] || y >= region[3]) return;
    n++;
    sx += x;
    sy += y;
    [minX, maxX, minY, maxY] = [
      Math.min(minX, x),
      Math.max(maxX, x),
      Math.min(minY, y),
      Math.max(maxY, y),
    ];
  });
  if (n === 0) return { pixels: 0, x: NaN, y: NaN, minX: NaN, maxX: NaN, minY: NaN, maxY: NaN };
  return { pixels: n, x: sx / n, y: sy / n, minX, maxX, minY, maxY };
}

// The highest team colour mask (0..255) among a team's model pixels. BAR's
// factions differ: Armada's masks reach 255, Cortex's stop near 190.
export function highestMask(classes: PixelImage, team: number): number {
  let highest = 0;
  eachPixel(classes, (_, c, t, mask) => {
    if (c === PixelClass.Model && t === team) highest = Math.max(highest, mask);
  });
  return highest;
}

// Mean colour (0..1) of a team's model pixels that are (almost) all team colour
// by their texture's mask, and of its pixels of the classes in `whole` (boxes,
// markers: all team colour), or null if there are none; and how many there are.
export function teamMaskedColour(
  classes: PixelImage,
  colour: PixelImage,
  team: number,
  whole: readonly number[] = [],
  minMask = 230,
): { colour: Rgb | null; pixels: number } {
  const sum: Rgb = [0, 0, 0];
  let n = 0;
  const [ri, bi] = colour.bgra ? [2, 0] : [0, 2];
  eachPixel(classes, (at, c, t, mask) => {
    const teamColoured = c === PixelClass.Model ? mask >= minMask : whole.includes(c);
    if (t !== team || !teamColoured) return;
    for (const [k, channel] of [ri, 1, bi].entries()) sum[k] += colour.bytes[at + channel];
    n++;
  });
  return { colour: n === 0 ? null : (sum.map((s) => s / n / 255) as Rgb), pixels: n };
}

// Mean absolute difference per channel (0..255) between two colour frames, over
// the pixels of one class.
export function meanDifference(
  classes: PixelImage,
  a: PixelImage,
  b: PixelImage,
  pixelClass: number,
): number {
  let total = 0;
  let n = 0;
  const [ri, bi] = a.bgra ? [2, 0] : [0, 2];
  eachPixel(classes, (at, c) => {
    if (c !== pixelClass) return;
    for (const k of [ri, 1, bi]) total += Math.abs(a.bytes[at + k] - b.bytes[at + k]);
    n += 3;
  });
  return n === 0 ? 0 : total / n;
}

// Distinct colours among the matching pixels, at 4 bits per channel.
export function colourVariety(classes: PixelImage, colour: PixelImage, pixelClass: number): number {
  const seen = new Set<number>();
  eachOfClass(classes, colour, pixelClass, null, ([r, g, b]) => {
    seen.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
  });
  return seen.size;
}

// How well a shaded colour matches a team colour: the cosine between the two as
// RGB directions (1 = the same hue and saturation, whatever the brightness).
export function colourMatch(seen: readonly number[], expected: readonly number[]): number {
  const dot = seen[0] * expected[0] + seen[1] * expected[1] + seen[2] * expected[2];
  const norm = Math.hypot(...seen) * Math.hypot(...expected);
  return norm === 0 ? 0 : dot / norm;
}
