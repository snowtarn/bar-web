// Downloads a room's game while its people wait, with the build of the site's default engine that
// they will run: the version's own for a player on BAR's lobby (`lobbyPlayer`), else the light one.
// The plain build is enough there: the BARb build differs only in its own files.

import { allowedOrigins } from "../../shared/own-address.mjs";
import { pagesOf } from "../../shared/page-addresses.mjs";
import { defaultEngine, engineBuild } from "../../shared/site-engines.mjs";
import { engineArch, engineDevice } from "../../ui/engine-support.mjs";
import { makeSimWorker } from "../replay/make-sim-worker.mjs";
import { createWarmer, warmRequest } from "../replay/warm-up.mjs";
import { FIXED_SETUP } from "../skirmish/setup.mjs";

// The data sources add "/<path>" themselves.
const bare = (address) => address.replace(/\/+$/, "");

export function createRoomWarmer(site, options = {}) {
  const {
    here = globalThis.location.href,
    makeWorker = makeSimWorker,
    onShare = () => {},
  } = options;
  const arch = engineArch(null, engineDevice(), true);
  const origins = allowedOrigins(here, site);
  const warmer = createWarmer(
    makeWorker,
    (answer) => console.info("[room] game files ready", JSON.stringify(answer)),
    onShare,
  );
  return {
    warm(battle, { content, fallbacks = [] }, { lobbyPlayer = false } = {}) {
      const engine = engineBuild(defaultEngine(site), { lobbyPlayer });
      const manifest = new URL(engine?.manifest ?? "/manifest.json", here).href;
      const stores = { content: bare(content), fallbacks: fallbacks.map(bare) };
      warmer.warm(warmRequest({ manifest, arch, origins, ...stores, battle }));
    },
    stop: warmer.stop,
  };
}

// The same for the game that rooms play, by its map, from the site's content store.
export function siteRoomWarmer(site, options = {}) {
  const pages = pagesOf(new URLSearchParams(), options.here ?? globalThis.location.href, site);
  const store = { content: pages.content, fallbacks: pages.contentFallbacks ?? [] };
  const warming = createRoomWarmer(site, options);
  return {
    map: (name) => warming.warm({ game: FIXED_SETUP.game, map: name }, store),
    stop: warming.stop,
  };
}
