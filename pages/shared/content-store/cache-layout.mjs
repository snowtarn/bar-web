// The game files' store in the browser's private file system (player/replay/opfs-cache.mjs): its
// directory, and the names in it that more than one module needs.

export const CACHE_NAME = "bar-web-content-v2";
export const CONTENT = "content"; // in it: the game's files, beside the engine's by stamp

export const BY_STAMP = "by-stamp"; // a manifest's files by their stamp: by-stamp/<stamp dir>/<path>
export const TMP = "tmp"; // tmp/<context>/: files being written
export const PACKS = "packs"; // packs/<id>.pack with its index packs/<id>.json (pack-store.mjs)
export const PACK = ".pack";
export const INDEX = ".json";
export const LOOSE_POOL = "pool"; // where pool files were kept before packs
export const MARK = ".ok"; // beside a file kept in place where there is no move()
export const USED = "used"; // which content was in use when a game started (content-items.mjs)
export const USES = "uses"; // which runs used which stamps (stamp-cleanup.mjs)
export const WRITERS_LOCK = "bar-web-content:writers"; // held shared while anything is written

export const stampDir = (stamp) => `s${encodeURIComponent(stamp)}`;
