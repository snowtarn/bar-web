// Can this engine build play a replay with the local content? Checked before a long run: the
// replay needs the engine version that recorded it, its game (a rapid package: a versions.gz
// row names it, packages/<md5>.sdp is there once downloaded) and its map archive, and it must
// carry checksums to verify.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  engineVersion,
  expectedFromDemo,
  mapName,
  startScript,
} from "../../../../pages/player/data/demo.mjs";
import { mapArchive } from "../common/maps.ts";

/** The game the replay was played with (`gametype` in its start script). */
export function gameName(script: string): string {
  const found = /^\s*gametype\s*=\s*([^;]*);/im.exec(script);
  if (!found) throw new Error("no gametype in the replay's start script");
  return (found[1] as string).trim();
}

/** The versions.gz files of every rapid repository under `content`, sorted. */
function versionFiles(content: string): string[] {
  const rapid = join(content, "rapid");
  if (!existsSync(rapid)) return [];
  return readdirSync(rapid, { recursive: true, encoding: "utf8" })
    .filter((p) => p.split("/").length === 3 && p.endsWith("/versions.gz"))
    .sort()
    .map((p) => join(rapid, p));
}

/** The package md5 of `game` in any rapid repository's versions.gz, or null. */
export function rapidPackage(content: string, game: string): string | null {
  for (const file of versionFiles(content))
    for (const row of gunzipSync(readFileSync(file)).toString("utf8").split("\n")) {
      const fields = row.split(",");
      if (fields.length >= 4 && fields[3] === game) return fields[1] as string;
    }
  return null;
}

function gameProblem(content: string, game: string): string | null {
  const md5 = rapidPackage(content, game);
  if (md5 === null) return `game '${game}' is in no rapid repository under ${content}/rapid`;
  if (!existsSync(join(content, "packages", `${md5}.sdp`)))
    return `game '${game}' (package ${md5}) is not downloaded`;
  return null;
}

/** Every reason a run of the (gunzipped) replay cannot reproduce it; empty when it can try. */
export function problems(demo: Uint8Array, content: string, engine: string): string[] {
  const found: string[] = [];
  const recorded = engineVersion(demo);
  if (recorded !== engine)
    found.push(`replay recorded with engine ${recorded}, this build is ${engine}`);
  const script = startScript(demo);
  const game = gameProblem(content, gameName(script));
  if (game) found.push(game);
  const map = mapName(script);
  if (mapArchive(content, map) === null) found.push(`map '${map}' is not in ${content}/maps`);
  if (expectedFromDemo(demo, "").demo.length === 0)
    found.push("the replay carries no checksums to verify");
  return found;
}
