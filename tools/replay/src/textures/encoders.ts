// The pinned encoders (scripts/install-texture-tools.sh) run on one image
// each: astcenc for ASTC, etcpak for ETC2. Each call writes the image as a PNG
// into a scratch directory, runs the encoder and reads its blocks back; with
// `decode` it also decodes them (the encoder's own decoder) to measure the error.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RgbaImage, TextureFormat } from "../../../../renderer/ts/assets/src/index.ts";
import { decodePng, encodePng } from "../common/png.ts";
import { readAstcFile, readPvrBlocks, writeAstcFile } from "./block-files.ts";
import { crop, padTo } from "./images.ts";

export interface Encoders {
  /** The directory whose bin/ holds astcenc and etcpak. */
  tools: string;
  /** astcenc's quality preset (-fast, -medium, -thorough, ...). */
  astcQuality: string;
  /** astcenc's threads per call (its default: one per core). The blocks do not depend on it. */
  astcThreads?: number;
}

export interface Encoded {
  blocks: Uint8Array;
  /** The blocks decoded again (with `decode`), at the image's size. */
  decoded: RgbaImage | null;
}

export interface EncodeOptions {
  /** Alpha is 1 everywhere (BC1 sources): ASTC then spends no bits on it. */
  rgbOnly: boolean;
  decode: boolean;
}

const ASTC_BLOCK: Partial<Record<TextureFormat, number>> = {
  "astc-4x4-unorm": 4,
  "astc-8x8-unorm": 8,
};
const ETCPAK_CODEC: Partial<Record<TextureFormat, string>> = {
  "etc2-rgb8unorm": "etc2_rgb",
  "etc2-rgba8unorm": "etc2_rgba",
};

// Runs `body` with a new scratch directory, removed afterwards.
function inScratch<T>(body: (dir: string) => T): T {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "phone-textures-"));
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function run(tool: string, args: string[]): void {
  execFileSync(tool, args, { stdio: ["ignore", "ignore", "pipe"] });
}

/** astcenc's thread count argument, if one is set. */
const threadArgs = (threads?: number) => (threads ? ["-j", String(threads)] : []);

/** astcenc's arguments to compress `input` into `output` (LDR, linear: the textures are unorm). */
export function astcencArgs(
  input: string,
  output: string,
  block: number,
  quality: string,
  rgbOnly: boolean,
  threads?: number,
) {
  return [
    "-cl",
    input,
    output,
    `${block}x${block}`,
    quality,
    ...(rgbOnly ? ["-esw", "rgb1"] : []),
    ...threadArgs(threads),
  ];
}

/**
 * etcpak's arguments to compress `input` into `output` with `codec`. Its mode
 * heuristics stay on: without them the error is far larger (arm_color at
 * 2,048 px: 23.7 against 36.2 dB in red).
 */
export function etcpakArgs(input: string, output: string, codec: string) {
  return ["-c", codec, input, output];
}

function encodeAstc(enc: Encoders, image: RgbaImage, block: number, o: EncodeOptions): Encoded {
  const astcenc = join(enc.tools, "bin", "astcenc");
  return inScratch((dir) => {
    const [input, output, decoded] = ["in.png", "out.astc", "dec.png"].map((f) => join(dir, f)) as [
      string,
      string,
      string,
    ];
    writeFileSync(input, encodePng(image, { level: 1 }));
    run(astcenc, astcencArgs(input, output, block, enc.astcQuality, o.rgbOnly, enc.astcThreads));
    const file = readAstcFile(new Uint8Array(readFileSync(output)));
    if (!o.decode) return { blocks: file.blocks, decoded: null };
    writeFileSync(output, writeAstcFile(file));
    run(astcenc, ["-dl", output, decoded, ...threadArgs(enc.astcThreads)]);
    return { blocks: file.blocks, decoded: decodePng(new Uint8Array(readFileSync(decoded))) };
  });
}

function encodeEtc2(enc: Encoders, image: RgbaImage, codec: string, o: EncodeOptions): Encoded {
  const etcpak = join(enc.tools, "bin", "etcpak");
  return inScratch((dir) => {
    const [input, output, decoded] = ["in.png", "out.pvr", "dec.png"].map((f) => join(dir, f)) as [
      string,
      string,
      string,
    ];
    writeFileSync(input, encodePng(padTo(image, 4), { level: 1 }));
    run(etcpak, etcpakArgs(input, output, codec));
    const blocks = new Uint8Array(readPvrBlocks(new Uint8Array(readFileSync(output))));
    if (!o.decode) return { blocks, decoded: null };
    run(etcpak, ["-v", output, decoded]);
    const full = decodePng(new Uint8Array(readFileSync(decoded)));
    return { blocks, decoded: crop(full, image.width, image.height) };
  });
}

/** One level in `format` (an ASTC or ETC2 format), with its decoded image if asked. */
export function encodeLevel(
  enc: Encoders,
  image: RgbaImage,
  format: TextureFormat,
  o: EncodeOptions,
): Encoded {
  const block = ASTC_BLOCK[format];
  if (block) return encodeAstc(enc, image, block, o);
  const codec = ETCPAK_CODEC[format];
  if (codec) return encodeEtc2(enc, image, codec, o);
  throw new Error(`no encoder for ${format}`);
}
