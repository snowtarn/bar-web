// A map archive's files, extracted once into $BAR_WEB_ROOT/cache/maps/<archive> with 7z, with
// files.txt listing them (pages read them without an engine). The archive is untrusted data:
// it is only unpacked. Nothing incomplete is kept.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { archiveStem } from "../../../../pages/player/data/replay-info.mjs";
import { barWebRoot } from "./workspace.ts";

/** The archive (.sd7 or .sdz) of the map called `name` in content/maps, or null. */
export function mapArchive(content: string, name: string): string | null {
  const wanted = archiveStem(name);
  const maps = join(content, "maps");
  if (!existsSync(maps)) return null;
  const found = readdirSync(maps).find(
    (f) => /\.sd[7z]$/i.test(f) && archiveStem(f.slice(0, -4)) === wanted,
  );
  return found ? join(maps, found) : null;
}

/** The files under `dir`, relative, sorted. */
export function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort();
}

/** The folder of the archive's extracted files. */
export function extractedMap(archive: string, root = barWebRoot()): string {
  const dir = join(root, "cache", "maps", basename(archive));
  if (existsSync(join(dir, "files.txt"))) return dir;
  const partial = `${dir}.partial.${process.pid}`;
  rmSync(partial, { recursive: true, force: true });
  try {
    execFileSync("7z", ["x", "-y", "-bd", `-o${partial}`, archive], {
      stdio: ["ignore", "ignore", 2],
    });
  } catch (error) {
    rmSync(partial, { recursive: true, force: true });
    throw new Error(`could not extract ${archive}: ${error}`);
  }
  writeFileSync(
    join(partial, "files.txt"),
    filesUnder(partial)
      .map((f) => `${f}\n`)
      .join(""),
  );
  rmSync(dir, { recursive: true, force: true });
  renameSync(partial, dir);
  return dir;
}
