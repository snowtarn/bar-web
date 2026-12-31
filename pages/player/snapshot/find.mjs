// Whether the data host has a snapshot of the game about to start (index-file.mjs), and its
// download. Whatever goes wrong here means the normal load.

import { describeGame, sameGame } from "./description.mjs";
import { findSnapshot, indexUrl, readIndex } from "./index-file.mjs";
import { fetchSnapshot } from "./resume.mjs";

export const NONE = { snapshot: null, others: false };

// {snapshot: {url, bytes, description} of the one to start from, or null, others: whether the host has
// snapshots, but of other games only}. bytes: of its download.
export async function snapshotFor(description, { contentBase, threads }, fetchFn = fetch) {
  const { package: enginePackage } = description.engine;
  if (!enginePackage) return NONE;
  const index = indexUrl(contentBase, enginePackage);
  const listed = await readIndex(index, fetchFn);
  const found = await findSnapshot(listed, description, threads);
  if (!found) return { snapshot: null, others: listed.length > 0 };
  const url = new URL(found.file, new URL(index, globalThis.location?.href)).href;
  return { snapshot: { url, bytes: found.bytes, description }, others: false };
}

// enginePackage: the id in the engine's manifest. A development site's build has none, and so no
// snapshots.
export const describeRun = ({ enginePackage, arch, ...inputs }) =>
  describeGame({ engine: { package: enginePackage ?? null, arch }, ...inputs });

// The image names what it was made from too, so a wrong index starts no wrong game.
// options: `small` (replay/engine-memory.mjs), onRead(came, all) with the bytes of its download, and fetchSnapshot's.
export async function bringSnapshot(
  { url, bytes, description },
  onFailure,
  { small = false, onRead = () => {}, ...options } = {},
) {
  const accept = (head) => {
    if (!sameGame(head.description, description)) throw new Error("it was made from another game");
  };
  try {
    const device = { arch: description.engine.arch, small };
    const reading = { onRead: (share) => onRead(share * bytes, bytes), downloadBytes: bytes };
    return await fetchSnapshot(url, device, { ...options, ...reading, accept });
  } catch (error) {
    onFailure(error);
    return null;
  }
}
