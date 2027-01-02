// The publish command's options (cli/publish.ts) and what they decide.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { ExitError } from "../common/exit-error.ts";

export interface PublishOptions {
  input: string; // a replay file, or a fetched replay's id or link
  out: string; // the out root
  raw: string | null; // a raw recording to use instead of recording
  package: string | null; // a recording made elsewhere, instead of recording and encoding
  keepRaw: boolean;
  force: boolean;
  noGround: boolean;
  noTextures: boolean;
  threads: number;
  draft: boolean;
  lowMemory: boolean; // the steps one after the other
  engineThreads: number | null; // null: the engine decides, by the CPUs there are
  plan: boolean;
}

export const USAGE =
  "usage: replay publish [--raw FILE | --package FILE] [--keep-raw] [--force] [--no-ground] [--no-textures] [--threads N] [--draft] [--low-memory] [--engine-threads N] [--plan] <replay file | id> <out root>";

// A draft's chunk compressor and astcenc preset: about a quarter of the compressing time of
// the default Brotli 9, for larger chunks; the phone textures several times faster.
export const DRAFT_COMPRESSOR = "brotli-5";
export const DRAFT_TEXTURE_QUALITY = "-fast";

function countOf(option: string, text: string): number {
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1) throw new ExitError(`${option} takes a count`);
  return count;
}

/** The value of --engine-threads; null when it is not given. */
export const engineThreadsOf = (text: string | undefined) =>
  text === undefined ? null : countOf("--engine-threads", text);

export function parsePublishArgs(args: string[]): PublishOptions {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      raw: { type: "string" },
      package: { type: "string" },
      "keep-raw": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      "no-ground": { type: "boolean", default: false },
      "no-textures": { type: "boolean", default: false },
      threads: { type: "string", default: "1" },
      draft: { type: "boolean", default: false },
      "low-memory": { type: "boolean", default: false },
      "engine-threads": { type: "string" },
      plan: { type: "boolean", default: false },
    },
  });
  const [input, out] = positionals;
  if (positionals.length !== 2 || !input || !out) throw new ExitError(USAGE);
  if (values.raw && !existsSync(values.raw))
    throw new ExitError(`no such raw recording: ${values.raw}`);
  if (values.package && !existsSync(values.package))
    throw new ExitError(`no such package: ${values.package}`);
  if (values.package && (values.raw || values.draft)) throw new ExitError(USAGE);
  return {
    input,
    out,
    raw: values.raw ?? null,
    package: values.package ?? null,
    keepRaw: values["keep-raw"],
    force: values.force,
    noGround: values["no-ground"],
    noTextures: values["no-textures"],
    threads: countOf("--threads", values.threads),
    draft: values.draft,
    lowMemory: values["low-memory"],
    engineThreads: engineThreadsOf(values["engine-threads"]),
    plan: values.plan,
  };
}

/** The chunks' compressor option: none (the default) unless a draft. */
export const compressorArgs = (o: PublishOptions) =>
  o.draft ? ["--compressor", DRAFT_COMPRESSOR] : [];

/** The record step's option for the engine's threads: none (the default) unless given. */
export const engineThreadArgs = (o: PublishOptions) =>
  o.engineThreads === null ? [] : ["--engine-threads", String(o.engineThreads)];

/** The phone textures' quality option: none (the default) unless a draft. */
export const textureArgs = (o: PublishOptions) =>
  o.draft ? [`--quality=${DRAFT_TEXTURE_QUALITY}`] : [];
