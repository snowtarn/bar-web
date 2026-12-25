// Asks a phone, before the engine or skirmish page downloads anything, whether to go on, with
// the size of what the device still lacks (download-notice.mjs). A computer, a phone that said
// yes before, or one that has nearly all of it is not asked. Resolves when the person goes on.

import { CACHE_NAME } from "../../shared/content-store/cache-layout.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { engineDevice } from "../../ui/engine-support.mjs";
import { clearProblem, showProblem } from "../../ui/problem.mjs";
import { cacheEntries } from "../replay/mounts.mjs";
import { openCache, openContent, sortEntries } from "../replay/opfs-cache.mjs";
import { programBytesOf } from "../replay/program.mjs";
import { contentToDownload } from "../replay/replay-content.mjs";
import { lookupSource } from "../replay/sources.mjs";
import { storeFetch } from "../replay/store-fetch.mjs";
import { homeAddress } from "../ui/home-link.mjs";
import {
  accepted,
  bytesToDownload,
  FIRST_VISIT,
  GAME_STORED_FILES,
  noticeCard,
  remember,
  SKIP_BELOW_BYTES,
} from "./download-notice.mjs";

const sumOf = (entries) => entries.reduce((n, { size }) => n + (size ?? 0), 0);

// The engine's files not stored yet; the program counts when any file is missing (the browser's cache keeps it).
async function engineMissing(manifestUrl, dir) {
  const manifest = await (await fetch(manifestUrl)).json();
  const { kept, missing } = await sortEntries(dir, cacheEntries(manifest.mounts));
  const program = missing.length > 0 ? await programBytesOf(manifest, manifestUrl) : 0;
  return { bytes: sumOf(missing) + program, stored: kept.length > 0 };
}

const contentSource = async (source, dir) =>
  lookupSource(source.base, await openContent(dir), storeFetch(source));

async function contentMissing(content, dir) {
  const missing = await contentToDownload(await contentSource(content.source, dir), content.setup);
  return { bytes: missing.bytes, stored: missing.storedFiles > 0 };
}

// Where the page does not know the game and map: a typical amount, unless many game files are stored.
async function typicalContent(dir) {
  const stored = await (await contentSource({ kind: "http", base: "" }, dir)).stored();
  const files = [...stored].filter((path) => path.startsWith("pool/")).length;
  return { bytes: files >= GAME_STORED_FILES ? 0 : GAME_TYPICAL_BYTES, stored: files > 0 };
}

async function lackOf(manifestUrl, content) {
  const dir = await openCache(CACHE_NAME);
  const engine = await engineMissing(manifestUrl, dir);
  const game = await (content ? contentMissing(content, dir) : typicalContent(dir));
  return {
    engine: engine.bytes,
    content: game.bytes,
    contentKnown: Boolean(content),
    stored: engine.stored || game.stored,
  };
}

export async function askDownload(
  manifestUrl,
  what = "replay",
  { content, env = globalThis } = {},
) {
  if (!engineDevice(env).coarse || accepted()) return;
  const lack = await lackOf(manifestUrl, content).catch(() => FIRST_VISIT);
  if (bytesToDownload(lack) < SKIP_BELOW_BYTES) return;
  const home = homeAddress(await readSite(env.location.href), env.location.href);
  await new Promise((proceed) => {
    showProblem(env.document.body, noticeCard(lack, { proceed, home, what }), { over: true });
  });
  clearProblem(env.document.body);
  remember();
}
