// The loading screen's stages: the load's steps (loading.mjs STEPS) grouped into the few a
// player knows, each with a fill from 0 to 1.

export const STAGES = [
  { key: "fetch", label: "Fetching", steps: ["resolve", "verify-files", "download"] },
  { key: "prepare", label: "Preparing", steps: ["content", "mount", "load-engine"] },
  { key: "engine", label: "Engine", steps: ["engine", "engine-archive"] },
  { key: "world", label: "Map and game", steps: ["engine-map", "engine-game"] },
  { key: "start", label: "Starting", steps: ["start", "simulate"] },
];

const fillOf = (stage, step, share) =>
  (stage.steps.indexOf(step) + (share[step] ?? 0)) / stage.steps.length;

// share: {step: 0..1}, how far the step is, where that is known.
// state: "done" | "active" | "failed" | "waiting". A step no stage knows leaves all waiting.
export function stagesOf({ step, share = {}, error, finished, stages = STAGES }) {
  const playing = step === "simulate" || Boolean(finished);
  const current = stages.findIndex((s) => s.steps.includes(step));
  return stages.map((stage, i) => {
    if (playing || i < current) return { ...stage, state: "done", fill: 1 };
    if (i > current || current < 0) return { ...stage, state: "waiting", fill: 0 };
    return {
      ...stage,
      state: error ? "failed" : "active",
      fill: fillOf(stage, step, share),
    };
  });
}
