// The loading screen's stages: the load's steps (loading.mjs STEPS) grouped into the few a
// player knows, each with a fill from 0 to 1.

export const STAGES = [
  { key: "fetch", label: "Fetching", steps: ["resolve", "verify-files", "download"] },
  { key: "prepare", label: "Preparing", steps: ["content", "mount", "load-engine"] },
  { key: "engine", label: "Engine", steps: ["engine", "engine-archive"] },
  { key: "world", label: "Map and game", steps: ["engine-map", "engine-game"] },
  { key: "start", label: "Starting", steps: ["start", "simulate"] },
];

export function downloadShare(download) {
  if (!download || download.files <= 0) return 0;
  return Math.min(1, (download.downloadedFiles + download.reusedFiles) / download.files);
}

function fillOf(stage, step, download) {
  const at = stage.steps.indexOf(step);
  const within = step === "download" ? downloadShare(download) : 0;
  return (at + within) / stage.steps.length;
}

// state: "done" | "active" | "failed" | "waiting". A step no stage knows leaves all waiting.
export function stagesOf({ step, download, error, finished, stages = STAGES }) {
  const playing = step === "simulate" || Boolean(finished);
  const current = stages.findIndex((s) => s.steps.includes(step));
  return stages.map((stage, i) => {
    if (playing || i < current) return { ...stage, state: "done", fill: 1 };
    if (i > current || current < 0) return { ...stage, state: "waiting", fill: 0 };
    return {
      ...stage,
      state: error ? "failed" : "active",
      fill: fillOf(stage, step, download),
    };
  });
}
