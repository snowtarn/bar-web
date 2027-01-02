// One replay from its id, link or file to its stream: the replay and its game and map fetched
// (replay fetch's steps, BAR's content through pr-downloader), recorded with the recorder
// (replay record's), encoded (replay encode's), and put in the output folder, or written to the
// bucket. A run that stopped starts again after its last finished step: a whole raw recording
// is not recorded again.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { keysFromEnv, putObject } from "../common/s3.ts";
import { contentDir, replayIdOf } from "../common/workspace.ts";
import { run as encode } from "../encode/cli/write.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { fetching } from "../fetch/cli/fetch.ts";
import { fetchContent } from "../fetch/content.ts";
import { fetchReplay } from "../fetch/fetch.ts";
import { engineOf } from "../record/cli/record.ts";
import { RAW_EXTENSION } from "../record/engine.ts";
import { record } from "../record/record.ts";
import type { Output, Settings } from "./settings.ts";

const log = (line: string) => process.stderr.write(`==> ${line}\n`);

/** The replay file and its id: a file as it is (its game and map fetched), else fetched. */
async function replayOf(input: string, root: string): Promise<{ file: string; id: string }> {
  if (existsSync(input)) {
    const file = resolve(input);
    const identity = replayIdentity(file);
    fetchContent(contentDir(root), "game", identity.gameVersion);
    fetchContent(contentDir(root), "map", identity.map);
    return { file, id: identity.id };
  }
  const id = replayIdOf(input);
  if (!id) throw new Error(`no such replay file, and no replay id in '${input}'`);
  const fetched = await fetchReplay(id, fetching());
  if (!fetched.file) throw new Error(`replay ${id}: nothing was fetched`);
  return { file: fetched.file, id };
}

/** Every file under `dir`, as paths relative to it with forward slashes. */
export function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => statSync(join(dir, path)).isFile())
    .map((path) => path.split(sep).join("/"))
    .sort();
}

const contentType = (path: string) =>
  path.endsWith(".json") ? "application/json" : "application/octet-stream";

/** The stream's files written under the bucket's prefix, in the replay's own folder. */
async function upload(dir: string, id: string, out: Extract<Output, { kind: "bucket" }>) {
  const keys = keysFromEnv();
  for (const path of filesUnder(dir)) {
    const key = `${out.prefix}${id}/${path}`;
    await putObject(out, keys, key, readFileSync(join(dir, path)), contentType(path));
  }
  log(`written to s3://${out.bucket}/${out.prefix}${id}/`);
}

/** A raw recording a run finished and checked: whole, and not marked failed (record.ts). */
export const recordedEarlier = (raw: string) =>
  existsSync(`${raw}.complete`) && !existsSync(`${raw}.failed`);

/** The replay's stream, made as the settings say; returns where it went. */
export async function processReplay(input: string, s: Settings): Promise<string> {
  process.env.BAR_WEB_ROOT = s.root;
  if (s.prDownloader) process.env.PR_DOWNLOADER = resolve(s.prDownloader);
  const { file, id } = await replayOf(input, s.root);
  const work = join(s.root, "runs", `process-${id}`);
  const raw = join(work, `raw.${RAW_EXTENSION}`);
  if (recordedEarlier(raw)) log(`recorded earlier: ${raw}`);
  else {
    const engine = await engineOf(s.recorder, s.root);
    mkdirSync(work, { recursive: true });
    await record({ replay: file, work, raw, engine, content: contentDir(s.root), root: s.root });
  }
  const streamDir = s.out.kind === "folder" ? join(s.out.dir, id) : join(work, "stream");
  await encode([raw, streamDir, "--replay", file]);
  if (s.out.kind === "bucket") await upload(streamDir, id, s.out);
  log(`stream: ${streamDir}`);
  return streamDir;
}
