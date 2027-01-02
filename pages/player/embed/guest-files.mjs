// The files of a recording that the page around the player has. They stand under an address of
// their own which no network knows, so everything that fetches a recording's files works as it
// does on our site, with guestFetch() for its fetch. Nothing else may be fetched through it: the
// recording comes from strangers, and its lists must not choose what the browser asks of whom.
//
// A file of the game or the map is content-addressed: our stores are asked first, and the page
// around is for the ones that they have not (shared/data-sources.mjs asks in that order).

import { soundSideFile } from "./side-files.mjs";
import { unpacked } from "./unpack.mjs";

const HOST = "https://recording.invalid/";
/** Where the recording is. As deep as a published one, whose index names `../../../../content/`. */
export const GUEST_RECORDING = `${HOST}recordings/a/b/c/`;
/** The store of what the page around has of the game's files. */
export const GUEST_STORE = `${HOST}content/`;
export const GUEST_MINIMAP = `${GUEST_RECORDING}minimap.br`;

const HASHED = /^(pool\/[0-9a-f]{2}\/[0-9a-f]{30}|sha256\/[0-9a-f]{2}\/[0-9a-f]{64})\.(gz|br)$/;
// Folders and a file in plain letters: no dots but before an ending, so no way up or out.
const PLAIN = /^([\w-]+\/){0,4}[\w-]+(\.[a-z0-9]{1,8}){0,3}$/i;

const after = (url, folder) => (url.startsWith(folder) ? url.slice(folder.length) : null);

/** What the page around calls the file at `url`, or null for no file of its. */
export function guestName(url) {
  const [href] = new URL(url).href.split(/[?#]/); // a hash in the query is for caches
  const content = after(href, GUEST_STORE);
  if (content !== null) return HASHED.test(content) ? `content/${content}` : null;
  const name = after(href, GUEST_RECORDING);
  return name !== null && PLAIN.test(name) ? name : null;
}

const answer = (status) => new Response(null, { status });

async function guestResponse(name, bytes) {
  const plain = await unpacked(name, bytes);
  const body = name.endsWith(".json") ? soundSideFile(name, plain) : plain;
  // told as unpacked, or the reader of the game's files would do it again
  return body ? new Response(body, { headers: { "content-encoding": "identity" } }) : answer(404);
}

/**
 * A fetch of the recording's files and of our own stores' (`stores`: their addresses), and of
 * nothing else. `ask(name)` gives the page's bytes, or null for a file that it has not.
 */
export function guestFetch({
  ask,
  stores,
  here = globalThis.location?.href,
  fetchFn = (url, init) => fetch(url, init),
}) {
  const ours = stores.map((store) => new URL(store, here).href);
  const isOurs = (href) => ours.some((store) => href.startsWith(store));
  return async (url, init) => {
    const { href } = new URL(url, here);
    if (isOurs(href)) return fetchFn(href, init);
    const name = guestName(href);
    if (!name) return answer(404);
    try {
      const bytes = await ask(name);
      return bytes ? await guestResponse(name, bytes) : answer(404);
    } catch (error) {
      console.warn(`${name}: ${error?.message ?? error}`);
      return answer(503); // asked again
    }
  };
}
