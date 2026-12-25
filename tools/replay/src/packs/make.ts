// Makes a game version's packs and their list (pages/player/data/bundles.mjs): each group's files
// unpacked, end to end, about PACK_BYTES to a pack, and each pack compressed as a whole. A pack of
// the version before is used again while at most MAX_UNUSED of its bytes are files that this
// version's group has not; the group's other files go into new packs.
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants, gunzipSync } from "node:zlib";
import {
  type GamePack,
  PACK_GROUPS,
  PACKS_FORMAT,
  type PackGroup,
  type PackList,
  packPath,
} from "../../../../pages/player/data/bundles.mjs";
import { mapLimited } from "../common/limited.ts";

// Unpacked: about 2 MB to send, since a broken download of a pack begins anew.
export const PACK_BYTES = 6 * 2 ** 20;
export const MAX_UNUSED = 0.25;

const AT_ONCE = 4;
const compressed = promisify(brotliCompress);

export const compress = (bytes: Uint8Array): Promise<Uint8Array> =>
  compressed(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });

/** A pool file's content by its md5. The page tells gzipped files from unpacked ones by their
 * first bytes, so a file that is gzip in itself cannot be in a pack. */
export function contentOf(md5: string, poolFile: Uint8Array): Uint8Array {
  const content = gunzipSync(poolFile);
  if (content[0] === 0x1f && content[1] === 0x8b)
    throw new Error(`the game file ${md5} is a gzip file itself: a pack cannot hold it`);
  if (createHash("md5").update(content).digest("hex") !== md5)
    throw new Error(`the pool file ${md5} is damaged`);
  return content;
}

/** Which packs of `previous` a group of the files `wanted` uses again, and the files they lack. */
export function reuse(wanted: string[], previous: GamePack[]) {
  const want = new Set(wanted);
  const unused = (pack: GamePack) =>
    pack.members.reduce((n, [md5, , length]) => n + (want.has(md5) ? 0 : length), 0);
  const reused = previous.filter((pack) => unused(pack) <= MAX_UNUSED * pack.size);
  const held = new Set(reused.flatMap((pack) => pack.members.map(([md5]) => md5)));
  return { reused, rest: wanted.filter((md5) => !held.has(md5)) };
}

/** `files` in runs of about `limit` bytes, in their order; empty files are left out. */
export function runsOf(files: { md5: string; size: number }[], limit = PACK_BYTES): string[][] {
  const runs: string[][] = [];
  let left = 0;
  for (const { md5, size } of files) {
    if (size === 0) continue;
    if (left <= 0) {
      runs.push([]);
      left = limit;
    }
    (runs.at(-1) as string[]).push(md5);
    left -= size;
  }
  return runs;
}

/** The pack of `files` ([md5, content]), and what is sent of it. */
export async function packOf(files: [string, Uint8Array][]) {
  let offset = 0;
  const members = files.map(([md5, { length }]): [string, number, number] => {
    offset += length;
    return [md5, offset - length, length];
  });
  const bytes = Buffer.concat(files.map(([, content]) => content));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const sent = await compress(bytes);
  const pack: GamePack = { sha256, size: bytes.length, packed: sent.length, members };
  return { pack, sent };
}

export interface PackStore {
  /** The pool file of an md5, as stored. */
  read: (md5: string) => Promise<Uint8Array>;
  /** Keeps a pack at its content path. It is served with Content-Encoding: br. */
  put: (path: string, bytes: Uint8Array) => Promise<unknown>;
}

async function newPacks(md5s: string[], sizes: Map<string, number>, store: PackStore) {
  const runs = runsOf(md5s.map((md5) => ({ md5, size: sizes.get(md5) ?? 0 })));
  return mapLimited(runs, AT_ONCE, async (run) => {
    const files: [string, Uint8Array][] = [];
    for (const md5 of run) files.push([md5, contentOf(md5, await store.read(md5))]);
    const { pack, sent } = await packOf(files);
    await store.put(packPath(pack.sha256), sent);
    return pack;
  });
}

/** The packs of `groups` (md5s in order), layered on the version before. `sizes`: unpacked. */
export async function makePacks(
  groups: Record<PackGroup, string[]>,
  sizes: Map<string, number>,
  previous: PackList | null,
  store: PackStore,
): Promise<Record<PackGroup, GamePack[]>> {
  const list = {} as Record<PackGroup, GamePack[]>;
  for (const group of PACK_GROUPS) {
    const { reused, rest } = reuse(groups[group], previous?.[group] ?? []);
    list[group] = [...reused, ...(await newPacks(rest, sizes, store))];
  }
  return list;
}

/** The list as the page reads it. */
export const packListText = (list: PackList): string =>
  JSON.stringify({ format: PACKS_FORMAT, ...list });
