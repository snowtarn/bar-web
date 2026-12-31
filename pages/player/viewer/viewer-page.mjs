// The engine page (viewer): watches a replay with the wasm engine, drawn by renderer v0
// (docs/engine-port.md). Every address parameter is checked by shared/own-address.mjs; a refused
// one is told on a card and nothing is fetched from it. Test parameters: options.mjs.
//   replay=<BAR replay link or id>  empty (or none on a site) asks for a link; a site also takes /replays/engine/<id>
//   source=dev|folder|opfs:<path>, index=URL  as on the replay page (pages/player/replay/entry.mjs)
//   engine=VERSION  the site's engine of that version (default: the site's default)
//   manifest=PATH  the engine's files, on the page's own origin only (its script runs as page code)
//   t=12:34  start there
//   wasm=32  the 32-bit engine build (engine-build.mjs)

import { allowedAddress, allowedOrigins, ownOrigin } from "../../shared/own-address.mjs";
import { pagesOf } from "../../shared/page-addresses.mjs";
import { replayIdInPath } from "../../shared/replay-id.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { askedEngine, engineBuild } from "../../shared/site-engines.mjs";
import { engineDevice } from "../../ui/engine-support.mjs";
import { RESTARTS_REPLAY, startReleaseNotice } from "../../ui/release-notice.mjs";
import { startUsage } from "../../usage/index.mjs";
import { track } from "../../usage/track.mjs";
import { startDebug } from "../debug/index.mjs";
import { useReplayDefaults } from "../features/range-settings.mjs";
import { replayRequest, requestAddresses } from "../replay/entry.mjs";
import { NotListed } from "../replay/replay-link.mjs";
import { sourceFromParams } from "../replay/source-param.mjs";
import { requireSameRelease } from "../spectate/handover.mjs";
import { PageProblem, refusalProblem, showPageProblem } from "../ui/page-problem.mjs";
import { askDownload } from "./download-ask.mjs";
import { asksForLink, viewerArch, watchesLive } from "./engine-build.mjs";
import {
  askedEngineOrProblem,
  deviceProblem,
  keepsFiles,
  otherVersion,
  requireEngine,
  startProblem,
} from "./engine-problems.mjs";
import { viewerOptions } from "./options.mjs";
import { replayLuaUI } from "./replay-panels.mjs";
import { startViewer } from "./viewer.mjs";

function pageProblemOf(thrown) {
  if (thrown instanceof NotListed) return new PageProblem("missing", { cause: thrown });
  const error = refusalProblem(thrown);
  return error instanceof PageProblem ? error : new PageProblem("failed", { cause: error });
}

const params = new URLSearchParams(location.search);
const mirroredId = replayIdInPath(location.pathname); // /replays/engine/<id>
if (mirroredId) params.set("replay", mirroredId);
// Throws an AddressRefused for any refused address parameter, the replay's too, before the
// device or engine is checked.
async function pageAddresses(here = location.href) {
  const site = await readSite(here);
  if (watchesLive(params)) requireSameRelease(site.release);
  if (asksForLink(params, site)) params.set("replay", ""); // as replay= empty: the link form
  const own = { origins: ownOrigin(here), shape: "json", what: "manifest=" };
  const asked = params.get("engine");
  const version = askedEngineOrProblem(site, asked, askedEngine(site, asked));
  const engine = engineBuild(version);
  const fallback = engine?.manifest ?? "manifest.json";
  const manifest = allowedAddress(params.get("manifest") ?? fallback, here, own);
  const origins = allowedOrigins(here, site);
  const pages = pagesOf(new URLSearchParams(), here, site);
  const content = pages.content.replace(/\/$/, ""); // the engine page's content base has no trailing "/"
  const fallbacks = pages.contentFallbacks;
  const index = mirroredId ? pages.engineIndex : undefined;
  const indexFallbacks = mirroredId ? pages.engineIndexes.slice(1) : [];
  const linked = sourceFromParams(params, content, fallbacks);
  requestAddresses(params, linked, { here, origins, index, indexFallbacks });
  const thumbs = new URL("thumbs/", pages.list).href; // the data host's map pictures (a live battle's)
  return { site, engine, manifest, origins, content, fallbacks, index, indexFallbacks, thumbs };
}

function reloadWithEngine(version) {
  const url = new URL(location.href);
  url.searchParams.set("engine", version);
  location.replace(url.href);
}

async function checkStart(manifest, arch, { release, light }) {
  const cannot = deviceProblem(
    engineDevice(globalThis, { withIsolation: true }),
    undefined,
    arch,
    params,
  );
  if (cannot) throw cannot;
  const filesKept = await keepsFiles(engineDevice());
  await requireEngine(manifest, { own: release });
  await askDownload(manifest, watchesLive(params) ? "battle" : "replay", { light });
  return { filesKept };
}

// A replay (not a live battle nor a measured run) has BAR's panels on non-touch screens.
function pageOptions(request, harness) {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const luaUI = request.spectate || harness?.measuring ? "stub" : replayLuaUI({ coarse });
  return viewerOptions(params, undefined, { luaUI });
}

export async function startViewerPage(harness = null) {
  const status = document.getElementById("status");
  const elements = {
    form: document.getElementById("open"),
    pick: document.getElementById("pick"),
    status,
  };
  const page = { canvas: document.querySelector("canvas"), status };
  page.debug = startDebug(params, page);
  page.usage = startUsage("engine");
  track("page_kind", { kind: watchesLive(params) ? "live" : "replay" });
  if (!watchesLive(params)) useReplayDefaults();
  startReleaseNotice({ consequence: RESTARTS_REPLAY });
  try {
    await startPage(page, elements, harness);
  } catch (thrown) {
    const problem = pageProblemOf(thrown);
    if (problem.kind === "failed") page.usage.failed(thrown); // not one the page foresaw
    window.result = {
      ...window.result,
      error: (thrown instanceof Error ? thrown : problem).message,
    };
    console.error(thrown);
    status.textContent = ""; // the card says it (the console has the details)
    showPageProblem(problem);
  }
}

async function startPage(page, elements, harness) {
  const { site, engine, manifest, origins, content, fallbacks, index, indexFallbacks, thumbs } =
    await pageAddresses();
  const arch = viewerArch(params, engineDevice());
  const { filesKept } = await checkStart(manifest, arch, {
    release: site.release,
    light: engine?.light === true,
  });
  const request = await replayRequest(params, elements, {
    origins,
    content,
    fallbacks,
    index,
    indexFallbacks,
  });
  if (request)
    window.result = await startViewer(
      manifest,
      page,
      pageOptions(request, harness),
      { ...request, arch, phone: engineDevice().coarse, thumbs, filesKept },
      harness,
    );
  const moved = otherVersion(window.result, site, engine?.version);
  if (moved instanceof PageProblem) throw moved;
  if (moved) reloadWithEngine(moved.version);
  const failed = !moved && startProblem(window.result);
  if (failed) throw failed;
}
