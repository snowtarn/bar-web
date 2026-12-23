// A BAR game version as a set of files, read from a rapid repository: its names from the
// package, its contents fetched when asked for.

import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { packageOf, packagePath, parseSdp, poolPath } from "../player/data/rapid.mjs";

export const REPOSITORY = "https://repos-cdn.beyondallreason.dev/byar/";
const NEWEST_TAG = "byar:test";

export async function download(path, fetchFn = fetch) {
  const response = await fetchFn(`${REPOSITORY}${path}`);
  if (!response.ok) throw new Error(`${response.status} for ${REPOSITORY}${path}`);
  return Buffer.from(await response.arrayBuffer());
}

export function newestName(versions) {
  const line = versions.split("\n").find((l) => l.startsWith(`${NEWEST_TAG},`));
  if (!line) throw new Error(`no ${NEWEST_TAG} in versions.gz`);
  return line.split(",")[3].trim();
}

// {name, has(path), text(path)}: paths are the game's, in lower case; a missing one reads "".
export async function openGame(read, versions, name) {
  const md5 = packageOf(versions, name);
  const sdp = parseSdp(gunzipSync(await read(packagePath(md5))));
  const files = new Map(sdp.map((f) => [f.name.toLowerCase(), f.md5]));
  return {
    name,
    paths: [...files.keys()],
    has: (path) => files.has(path),
    text: async (path) => {
      const id = files.get(path);
      return id ? content(read, id) : "";
    },
  };
}

async function content(read, md5) {
  const bytes = gunzipSync(await read(poolPath(md5)));
  if (createHash("md5").update(bytes).digest("hex") !== md5)
    throw new Error(`pool file ${md5} is damaged`);
  return bytes.toString("utf8");
}
