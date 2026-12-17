// A folder's files as the manifest lists them: path, size and SHA-256.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { mapLimited } from "../common/limited.ts";

export interface FileEntry {
  path: string; // relative to the folder, with "/"
  bytes: number;
  sha256: string;
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest("hex");
}

export async function fileEntry(dir: string, path: string): Promise<FileEntry> {
  const full = join(dir, path);
  return { path, bytes: (await stat(full)).size, sha256: await sha256File(full) };
}

async function pathsUnder(dir: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) found.push(...(await pathsUnder(dir, path)));
    else found.push(path);
  }
  return found;
}

// Files hashed at once: a recording of an hour's game has over a thousand files, more than a
// process may open at a time in the job's container.
export const FILES_AT_ONCE = 32;

/** Every file under `dir` except those `skip` names, sorted by path. */
export async function listFiles(
  dir: string,
  skip: (path: string) => boolean = () => false,
): Promise<FileEntry[]> {
  const paths = (await pathsUnder(dir)).filter((p) => !skip(p)).sort();
  return mapLimited(paths, FILES_AT_ONCE, (p) => fileEntry(dir, p));
}
