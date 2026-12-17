// A game's files brought into the browser's caches before it starts (sim-worker.mjs warm):
// engine, game content and models, map. A room starts it once game and map are known (about
// 14 s of a 35 s cold start). One at a time; a new map's replaces the last.
//   warmRequest({manifest, arch, origins, content, fallbacks, battle}) -> the worker's request
//   const warming = createWarmer(makeWorker, onDone, onShare);  warming.warm(request);  warming.stop()

export function warmRequest({ manifest, arch, origins, content, fallbacks = [], battle }) {
  return {
    warm: true,
    manifest,
    arch,
    origins,
    spectate: "warm-up", // game and map by name, no socket opened
    handover: { battle },
    source: { kind: "http", base: content, ...(fallbacks.length > 0 ? { fallbacks } : {}) },
  };
}

const sameBattle = (a, b) => a?.game === b?.game && a?.map === b?.map;

// The warm-up's models, as one download batch (sim-worker.mjs warm).
export const MODELS_BATCH = "models";

// The share of a warm-up's download done, in percent, or null. Nothing is told before the
// game's plan, which names the bulk: the engine's few files would fill the share at once.
export function warmShare(batches, data) {
  if (data.done?.warmed) return 100;
  if (data.plan) {
    const models = data.plan.backgroundBytes ?? 0;
    batches.set(MODELS_BATCH, { plannedBytes: models, receivedBytes: 0 });
  } else if (data.progress?.phase === "download") {
    batches.set(data.progress.batch ?? 0, data.progress);
  } else return null;
  return batches.has(MODELS_BATCH) ? shareOf(batches) : null;
}

function shareOf(batches) {
  let planned = 0;
  let have = 0;
  for (const p of batches.values()) {
    planned += (p.plannedBytes ?? 0) + (p.reusedBytes ?? 0);
    have += (p.receivedBytes ?? 0) + (p.reusedBytes ?? 0);
  }
  return planned > 0 ? Math.min(99, Math.floor((have / planned) * 100)) : 0;
}

// Warm-ups one at a time in a worker of `makeWorker()`: a request for another battle stops
// the one running. `onShare(percent)` never falls: a later batch only holds it.
export function createWarmer(makeWorker, onDone = () => {}, onShare = () => {}) {
  let worker = null;
  let battle = null;
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  return {
    warm(request) {
      if (sameBattle(battle, request.handover.battle)) return;
      stop();
      battle = request.handover.battle;
      const running = makeWorker();
      worker = running;
      const batches = new Map();
      let shown = -1;
      running.onmessage = ({ data }) => {
        const share = warmShare(batches, data);
        if (share !== null && share > shown) {
          shown = share;
          onShare(share);
        }
        if (!data.done && !data.error) return;
        onDone(data.done ?? { error: data.error });
        if (worker === running) stop();
      };
      running.postMessage(request);
    },
    stop,
  };
}
