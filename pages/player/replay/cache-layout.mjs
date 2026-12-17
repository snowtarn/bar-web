// Names in the cache's directory (opfs-cache.mjs) that more than one module needs.

export const BY_STAMP = "by-stamp"; // a manifest's files by their stamp: by-stamp/<stamp dir>/<path>
export const USES = "uses"; // which runs used which stamps (stamp-cleanup.mjs)
export const WRITERS_LOCK = "bar-web-content:writers"; // held shared while anything is written

export const stampDir = (stamp) => `s${encodeURIComponent(stamp)}`;
