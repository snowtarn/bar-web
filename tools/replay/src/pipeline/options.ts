// The publish command's options (cli/publish.ts) and what they decide.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { ExitError } from "../common/exit-error.ts";
import { formatOf } from "../publish/format-option.ts";
import type { StoredFormat } from "../publish/key.ts";

export interface PublishOptions {
  input: string; // a replay file, or a fetched replay's id or link
  out: string; // the out root
  raw: string | null; // a raw recording to use instead of recording
  keepRaw: boolean;
  force: boolean;
  noGround: boolean;
  noTextures: boolean;
  threads: number;
  draft: boolean;
  plan: boolean;
  format: StoredFormat;
}

export const USAGE =
  "usage: replay publish [--raw FILE] [--keep-raw] [--force] [--no-ground] [--no-textures] [--threads N] [--draft] [--format 7|6] [--plan] <replay file | id> <out root>";

// A draft's chunk compressor and astcenc preset: about a quarter of the compressing time of
// the default Brotli 9, for larger chunks; the phone textures several times faster.
export const DRAFT_COMPRESSOR = "brotli-5";
export const DRAFT_TEXTURE_QUALITY = "-fast";

export function parsePublishArgs(args: string[]): PublishOptions {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      raw: { type: "string" },
      "keep-raw": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      "no-ground": { type: "boolean", default: false },
      "no-textures": { type: "boolean", default: false },
      threads: { type: "string", default: "1" },
      draft: { type: "boolean", default: false },
      plan: { type: "boolean", default: false },
      format: { type: "string" },
    },
  });
  const [input, out] = positionals;
  if (positionals.length !== 2 || !input || !out) throw new ExitError(USAGE);
  if (values.raw && !existsSync(values.raw))
    throw new ExitError(`no such raw recording: ${values.raw}`);
  const threads = Number(values.threads);
  if (!Number.isInteger(threads) || threads < 1) throw new ExitError("--threads takes a count");
  return {
    input,
    out,
    raw: values.raw ?? null,
    keepRaw: values["keep-raw"],
    force: values.force,
    noGround: values["no-ground"],
    noTextures: values["no-textures"],
    threads,
    draft: values.draft,
    plan: values.plan,
    format: formatOf(values.format),
  };
}

/** The chunks' compressor option: none (the default) unless a draft. */
export const compressorArgs = (o: PublishOptions) =>
  o.draft ? ["--compressor", DRAFT_COMPRESSOR] : [];

/** The phone textures' quality option: none (the default) unless a draft. */
export const textureArgs = (o: PublishOptions) =>
  o.draft ? [`--quality=${DRAFT_TEXTURE_QUALITY}`] : [];
