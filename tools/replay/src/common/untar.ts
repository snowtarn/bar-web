// A tar archive's files and folders, read in Node alone (no tar program, which a Windows machine
// may not have): the POSIX ustar format GNU tar writes, with GNU's long names. Enough for the
// archives this repository makes (scripts/pack-recorder.sh), not for links or devices.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";

const BLOCK = 512;

export interface TarEntry {
  path: string;
  kind: "file" | "folder";
  data: Uint8Array;
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\0.*$/s, "");
const octal = (bytes: Uint8Array) => Number.parseInt(text(bytes).trim() || "0", 8);
const blocksOf = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

function headerPath(header: Uint8Array): string {
  const name = text(header.subarray(0, 100));
  const prefix = text(header.subarray(345, 500));
  return prefix ? `${prefix}/${name}` : name;
}

/** The archive's entries in order; throws on a kind of entry it does not take. */
export function tarEntries(archive: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let longName: string | null = null;
  for (let at = 0; at + BLOCK <= archive.length; ) {
    const header = archive.subarray(at, at + BLOCK);
    if (header.every((b) => b === 0)) break; // the archive's end
    const size = octal(header.subarray(124, 136));
    const type = String.fromCharCode(header[156] ?? 0);
    const data = archive.subarray(at + BLOCK, at + BLOCK + size);
    at += BLOCK + blocksOf(size);
    if (type === "L") {
      longName = text(data);
      continue;
    }
    const path = longName ?? headerPath(header);
    longName = null;
    if (type === "0" || type === "\0") entries.push({ path, kind: "file", data });
    else if (type === "5") entries.push({ path, kind: "folder", data: new Uint8Array() });
    else throw new Error(`${path}: a tar entry of type '${type}' is not taken`);
  }
  return entries;
}

/** `path` inside `root`, refusing one that would leave it (an absolute path or a `..`). */
export function inside(root: string, path: string): string {
  const relative = normalize(path);
  if (relative.startsWith("..") || relative.startsWith(sep) || /^[a-z]:/i.test(relative))
    throw new Error(`${path}: outside the folder it is unpacked into`);
  return join(root, relative);
}

/** Writes the archive's entries under `root`. */
export function untar(archive: Uint8Array, root: string): void {
  for (const entry of tarEntries(archive)) {
    const target = inside(root, entry.path);
    if (entry.kind === "folder") mkdirSync(target, { recursive: true });
    else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, entry.data);
    }
  }
}
