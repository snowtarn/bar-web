// A game's files read over HTTP from a content directory in BAR's data folder layout (rapid/,
// packages/, pool/), to draw a dumped frame with the game's own models without an engine (conformance suite).

import { gunzip } from "../data/gzip.mjs";
import { packageOf, packagePath, parseSdp, poolPath, VERSIONS_PATH } from "../data/rapid.mjs";

async function download(fetchFn, url) {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.blob();
}

// `names`: the files' paths; read(path) gives bytes (any case, as the engine's file system takes it) or null.
export async function gamePackage(base, gameName, fetchFn = fetch) {
  const versions = await gunzip(await download(fetchFn, `${base}/${VERSIONS_PATH}`));
  const game = packageOf(new TextDecoder().decode(versions), gameName);
  const sdp = parseSdp(await gunzip(await download(fetchFn, `${base}/${packagePath(game)}`)));
  const byName = new Map(sdp.map((file) => [file.name.toLowerCase(), file.md5]));
  const read = async (path) => {
    const md5 = byName.get(path.toLowerCase());
    return md5 ? gunzip(await download(fetchFn, `${base}/${poolPath(md5)}`)) : null;
  };
  return { names: sdp.map((file) => file.name), read };
}
// The package of the first store that has the game; a store that lists other games or cannot be read is passed by.
// The last store's refusal is the answer when none has it.
export async function packageInStores(bases, gameName, fetchFn = fetch) {
  let refusal = new Error("no content store to look in");
  for (const base of bases) {
    try {
      return await gamePackage(base, gameName, fetchFn);
    } catch (error) {
      refusal = error;
    }
  }
  throw refusal;
}
// The package's read(path) alone.
export async function gameFiles(base, gameName, fetchFn = fetch) {
  return (await gamePackage(base, gameName, fetchFn)).read;
}
