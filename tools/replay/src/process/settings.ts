// replay process's settings: the command line's, over those of a JSON file (--config), over the
// defaults. Where the recorder is, which pr-downloader fetches BAR's content, the workspace,
// and where the stream goes: a folder, or a bucket (s3://<bucket>/<prefix>, with --endpoint).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Output =
  | { kind: "folder"; dir: string }
  | { kind: "bucket"; bucket: string; prefix: string; endpoint: string; region: string };

export interface Settings {
  root: string; // the workspace: content, fetched replays, runs, caches
  recorder?: string; // a build folder, a recorder file or its address (recorder-location.ts)
  prDownloader?: string; // BAR's content downloader
  out: Output;
}

/** What a config file or the command line may give; all optional. */
export interface Given {
  root?: string;
  recorder?: string;
  prDownloader?: string;
  out?: string;
  endpoint?: string;
  region?: string;
}

const KEYS = ["root", "recorder", "prDownloader", "out", "endpoint", "region"] as const;

/** A config file's settings; refuses a key it does not know, so a typo is not ignored. */
export function readGiven(file: string): Given {
  const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const given: Given = {};
  for (const [key, value] of Object.entries(json)) {
    if (!(KEYS as readonly string[]).includes(key))
      throw new Error(`${file}: unknown setting '${key}' (known: ${KEYS.join(", ")})`);
    if (typeof value !== "string") throw new Error(`${file}: '${key}' must be a string`);
    given[key as keyof Given] = value;
  }
  return given;
}

/** The output `out` names: s3://<bucket>/<prefix> with an endpoint, else a folder. */
export function outputOf(out: string, endpoint?: string, region = "auto"): Output {
  const bucket = /^s3:\/\/([^/]+)\/?(.*)$/.exec(out);
  if (!bucket) return { kind: "folder", dir: resolve(out) };
  if (!endpoint) throw new Error(`${out}: a bucket needs --endpoint (an R2 account's S3 address)`);
  const prefix = bucket[2] ? `${(bucket[2] as string).replace(/\/+$/, "")}/` : "";
  return { kind: "bucket", bucket: bucket[1] as string, prefix, endpoint, region };
}

/** The settings: the command line's, then the file's, then the defaults. */
export function settingsOf(flags: Given, file: Given, defaultRoot: string): Settings {
  const pick = <K extends keyof Given>(key: K) => flags[key] ?? file[key];
  const root = resolve(pick("root") ?? defaultRoot);
  return {
    root,
    recorder: pick("recorder"),
    prDownloader: pick("prDownloader"),
    out: outputOf(pick("out") ?? join(root, "streams"), pick("endpoint"), pick("region")),
  };
}
