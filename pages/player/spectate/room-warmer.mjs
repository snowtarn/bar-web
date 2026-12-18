// Downloads a room's game while its players wait, with the site's default engine.
// The plain build is enough: the BARb build differs only in its own files.

import { allowedOrigins } from "../../shared/own-address.mjs";
import { defaultEngine } from "../../shared/site-engines.mjs";
import { engineArch, engineDevice } from "../../ui/engine-support.mjs";
import { createWarmer, warmRequest } from "../replay/warm-up.mjs";

// The data sources add "/<path>" themselves.
const bare = (address) => address.replace(/\/+$/, "");

const simWorker = () =>
  new Worker(new URL("../replay/sim-worker.mjs", import.meta.url), { type: "module" });

export function createRoomWarmer(site, options = {}) {
  const { here = globalThis.location.href, makeWorker = simWorker, onShare = () => {} } = options;
  const manifest = new URL(defaultEngine(site)?.manifest ?? "/manifest.json", here).href;
  const arch = engineArch(null, engineDevice(), true);
  const origins = allowedOrigins(here, site);
  const warmer = createWarmer(
    makeWorker,
    (answer) => console.info("[room] game files ready", JSON.stringify(answer)),
    onShare,
  );
  return {
    warm(battle, { content, fallbacks = [] }) {
      const stores = { content: bare(content), fallbacks: fallbacks.map(bare) };
      warmer.warm(warmRequest({ manifest, arch, origins, ...stores, battle }));
    },
    stop: warmer.stop,
  };
}
