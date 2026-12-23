// Writes player/viewer/wreck-table.mjs: the soft dark ground under each wreck and rock, as a rounded
// blob fitted to BAR's picture of it (unittextures/decals_features/featureaoplates_atlas.tga). The
// picture is 3.4 MB to download, too much for what shows of it beside a wreck; the table is a few KB.
// Run again when BAR adds wrecks; the table names the BAR commit it was made from. Needs `lua`, as the
// rocks' sizes are worked out in their files.
// Usage: node player/viewer/write-wreck-table.ts --bar DIR [--out FILE]
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { readTga } from "../../../renderer/ts/assets/dist/index.js";
import type { WreckPlate } from "../../../renderer/ts/scene/dist/index.js";
import { plateRects } from "../../../renderer/ts/scene/dist/index.js";

const FOLDER = "unittextures/decals_features";
const ELMOS = 16; // per unit of the pictures' sizes
const OPACITY = 0.66; // the widget's (gui_ground_ao_plates_features_gl4.lua)
const CONTRAST = 0.85; // and the power it takes the picture's alpha to
export const SAMPLES = 32; // a side, of each picture

/** A picture in the atlas, for the model `name`, and the size it is laid down with (elmos). */
export interface Picture {
  name: string;
  image: string;
  x: number;
  z: number;
  alpha: number;
}

/** How dark the ground is over a plate's square, SAMPLES a side, row by row (z), and the square's size. */
export interface Darkness {
  values: Float32Array;
  x: number;
  z: number;
}

/** The wreck a picture's name says it is for: `armcom_dead_6_6`, `cor3X3A_4_4` (name, sizes x and z). */
export function wreckPicture(image: string): Picture | null {
  const parts = /^(\w+_dead|[a-z]+\d+x\d+\w)_([\d.]+)_([\d.]+)$/i.exec(image);
  if (!parts) return null;
  const [, name, x, z] = parts as unknown as [string, string, string, string];
  return { name: name.toLowerCase(), image, x: Number(x) * ELMOS, z: Number(z) * ELMOS, alpha: 1 };
}

// Prints model, picture, sizes and opacity of every feature in a file that names a picture itself.
// Files may ask whether a map ships a texture of its own: yes, so that those models are listed too.
const LIST_FEATURES = `VFS = { FileExists = function() return true end }
for _, f in pairs(dofile(arg[1])) do
  local c = f.customparams or {}
  if c.decalinfo_texfile then
    print(f.object, c.decalinfo_texfile, c.decalinfo_sizex, c.decalinfo_sizez, c.decalinfo_alpha or 1)
  end
end`;

/** A line of LIST_FEATURES. */
export function featurePicture(line: string): Picture {
  const [model, image, x, z, alpha] = line.split("\t") as [string, string, string, string, string];
  return {
    name: model
      .replace(/^.*\//, "")
      .replace(/\.s3o$/i, "")
      .toLowerCase(),
    image: image.replace(/_aoplane\.\w+$/, ""),
    x: Number(x) * ELMOS,
    z: Number(z) * ELMOS,
    alpha: Number(alpha),
  };
}

/** How dark `plate` makes the ground at (x, z) from the wreck's origin: ground-blob.wgsl's formula. */
export function blobAt(plate: WreckPlate, x: number, z: number): number {
  const [halfX, halfZ, soft, opacity, midX, midZ] = plate;
  const round = Math.min(halfX, halfZ) * 0.7;
  const outX = Math.max(Math.abs(x - midX) - halfX + round, 0);
  const outZ = Math.max(Math.abs(z - midZ) - halfZ + round, 0);
  const out = Math.max(Math.hypot(outX, outZ) - round, 0);
  return opacity * Math.max(1 - out / soft, 0) ** 2;
}

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

/** The blob nearest to a picture, by least squares; what a wreck stands on counts for less. */
export function fitted({ values, x, z }: Darkness): WreckPlate {
  const [halfX, halfZ] = [x / 2, z / 2];
  const [midX, midZ] = middleOf(values, halfX, halfZ);
  let best: WreckPlate = [halfX, halfZ, 1, 0, 0, 0];
  let least = Number.POSITIVE_INFINITY;
  for (const hx of steps(0.05, 0.9, 18))
    for (const hz of steps(0.05, 0.9, 18))
      for (const soft of steps(0.1, 0.9, 9)) {
        const shape: WreckPlate = [
          hx * halfX,
          hz * halfZ,
          soft * Math.min(halfX, halfZ),
          1,
          midX,
          midZ,
        ];
        const { opacity, error } = scaled(shape, values, halfX, halfZ);
        if (error < least)
          [least, best] = [error, [shape[0], shape[1], shape[2], opacity, midX, midZ]];
      }
  return best;
}

// Sample `i`'s place, from the picture's middle.
const placeOf = (i: number, halfX: number, halfZ: number) =>
  [
    ((((i % SAMPLES) + 0.5) / SAMPLES) * 2 - 1) * halfX,
    (((Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * 2 - 1) * halfZ,
  ] as const;

// The middle of the dark: wrecks do not all lie around their model's origin. Squares, so that the
// wide faint edge, cut off by the picture's, counts for little.
function middleOf(values: Float32Array, halfX: number, halfZ: number): [number, number] {
  let [sum, sumX, sumZ] = [0, 0, 0];
  values.forEach((value, i) => {
    const [x, z] = placeOf(i, halfX, halfZ);
    sum += value ** 2;
    sumX += value ** 2 * x;
    sumZ += value ** 2 * z;
  });
  return sum > 0 ? [sumX / sum, sumZ / sum] : [0, 0];
}

// The opacity that brings `shape` nearest to `values`, and how far it stays off.
function scaled(shape: WreckPlate, values: Float32Array, halfX: number, halfZ: number) {
  let [both, own, all] = [0, 0, 0];
  for (let i = 0; i < values.length; i++) {
    const value = values[i] as number;
    const weight = value > 0.95 * OPACITY ? 0.3 : 1;
    const shade = blobAt(shape, ...placeOf(i, halfX, halfZ));
    both += weight * value * shade;
    own += weight * shade * shade;
    all += weight * value * value;
  }
  const opacity = Math.min(own > 0 ? both / own : 0, OPACITY);
  return { opacity, error: all - 2 * opacity * both + opacity * opacity * own };
}

type Image = ReturnType<typeof readTga>;

// The part `rect` of the atlas as darkness; null if it glows in a colour (under crystals) or is empty.
function darknessOf(atlas: Image, rect: readonly number[], picture: Picture): Darkness | null {
  const [u0, u1, v0, v1] = rect as [number, number, number, number];
  const values = new Float32Array(SAMPLES * SAMPLES);
  let [colour, opaque] = [0, 0];
  for (let i = 0; i < values.length; i++) {
    const u = u0 + ((u1 - u0) * ((i % SAMPLES) + 0.5)) / SAMPLES;
    const v =
      v1 -
      ((v1 - v0) * // the wreck's front (z) is the top of its picture
        (Math.floor(i / SAMPLES) + 0.5)) /
        SAMPLES;
    const at = (Math.floor(v * atlas.height) * atlas.width + Math.floor(u * atlas.width)) * 4;
    const [r, g, b, a] = atlas.data.subarray(at, at + 4) as unknown as [
      number,
      number,
      number,
      number,
    ];
    colour += Math.max(r, g, b) * a;
    opaque += a;
    values[i] = OPACITY * picture.alpha * (a / 255) ** CONTRAST;
  }
  return opaque > 0 && colour / opaque < 40 ? { values, x: picture.x, z: picture.z } : null;
}

const rounded = ([x, z, soft, opacity, midX, midZ]: WreckPlate) =>
  `[${Math.round(x)}, ${Math.round(z)}, ${Math.max(1, Math.round(soft))}, ${opacity.toFixed(2)}, ${Math.round(midX)}, ${Math.round(midZ)}]`;

/** The module's text: one line a model. */
export function tableModule(plates: [string, WreckPlate][], commit: string): string {
  const lines = plates.map(([name, plate]) => `  ${name}: ${rounded(plate)},`);
  return `// Generated by player/viewer/write-wreck-table.ts from BAR ${commit}: the dark ground under each wreck
// and rock, by its model: half its sizes x and z, how far it fades out (elmos), how dark, its middle x and z. Do not edit.
/** @type {import("../../../renderer/ts/scene/dist/index.js").WreckTable} */
export const WRECK_TABLE = {
${lines.join("\n")}
};
`;
}

/** The pictures a feature file's features name. */
export function featurePictures(path: string): Picture[] {
  const list = execFileSync("lua", ["-", path], { input: LIST_FEATURES });
  return list.toString().split("\n").filter(Boolean).map(featurePicture);
}

function picturesOf(bar: string, images: Iterable<string>): Picture[] {
  const wrecks = [...images].map(wreckPicture).filter((p) => p !== null);
  const features = join(bar, "features");
  const own = readdirSync(features)
    .map((file) => join(features, file))
    .filter((path) => path.endsWith(".lua") && readFileSync(path, "utf8").includes("decalinfo"))
    .flatMap(featurePictures);
  return [...wrecks, ...own].sort((a, b) => (a.name < b.name ? -1 : 1));
}

function main(): void {
  const { values } = parseArgs({
    options: {
      bar: { type: "string" },
      out: { type: "string", default: "player/viewer/wreck-table.mjs" },
    },
  });
  const { bar } = values;
  if (!bar)
    throw new Error("usage: node player/viewer/write-wreck-table.ts --bar DIR [--out FILE]");
  const file = (name: string) => join(bar, FOLDER, `featureaoplates_atlas.${name}`);
  const rects = plateRects(readFileSync(file("lua"), "utf8"));
  const atlas = readTga(readFileSync(file("tga")));
  const plates = picturesOf(bar, rects.keys()).flatMap((picture): [string, WreckPlate][] => {
    const rect = rects.get(picture.image.toLowerCase());
    const darkness = rect && darknessOf(atlas, rect, picture);
    return darkness ? [[picture.name, fitted(darkness)]] : [];
  });
  const commit = execFileSync("git", ["-C", bar, "rev-parse", "--short=8", "HEAD"]);
  writeFileSync(values.out, tableModule(plates, commit.toString().trim()));
}

if (import.meta.main) main();
