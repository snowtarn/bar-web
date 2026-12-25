// The watch page's loading screen: its steps and stages, on the replay pages' loading model
// (replay/loading.mjs), so a hang shows as a hang. A failure ends in the problem card (ui/page-problem.mjs).

import { createLoading } from "../replay/loading.mjs";
import { headingOfReplay } from "../viewer/load-heading.mjs";

export const STEPS = {
  recording: "Opening the recording",
  renderer: "Starting the renderer",
  map: "Loading the map",
  frame: "Decoding the first frame",
  picture: "Drawing the first picture",
};

export const STAGES = [
  { key: "fetch", label: "Fetching", steps: ["recording"] },
  { key: "prepare", label: "Preparing", steps: ["renderer"] },
  { key: "world", label: "Map", steps: ["map"] },
  { key: "start", label: "Starting", steps: ["frame", "picture"] },
];

const WHAT_TO_DO = {
  recording: "Check the link (the recording may have moved), or reload the page to try again.",
  renderer:
    "This browser could not start WebGPU or WebGL2: try a current Chrome, Edge, Safari or Firefox.",
  map: "Reload the page to try again.",
  frame: "Reload the page to try again. If it fails again, the recording is damaged.",
  picture: "Reload the page to try again.",
};

// A worker's message carries its stack: keep the first line.
export function advice(step, error) {
  const text = `${error?.message ?? error}`.split("\n")[0].replace(/^Error: /, "");
  return `${text}. ${WHAT_TO_DO[step] ?? "Reload the page to try again."}`;
}

// BAR names a replay file "<date>_<time>_<map>_<engine>.sdfz".
export function mapOfFileName(fileName) {
  const match = /^\d{4}-\d{2}-\d{2}_[\d-]+_(.+)_[^_]+\.sdfz$/.exec(fileName ?? "");
  return match ? match[1] : null;
}

export function headingOfDetails({ fileName, players } = {}) {
  const sides = [...new Set((players ?? []).map((p) => p.allyTeam))].sort((a, b) => a - b);
  const teams = sides.map((side) => players.filter((p) => p.allyTeam === side).map((p) => p.name));
  const map = mapOfFileName(fileName);
  return headingOfReplay({ map: map ? { name: map } : undefined, teams });
}

export function watchLoading(screen, { log = console.info, clock } = {}) {
  const loading = createLoading({
    show: (_text, snapshot) => screen.update(snapshot, loading.history()),
    log,
    clock,
    steps: STEPS,
    stages: STAGES,
  });
  const done = () => {
    loading.stop();
    screen.remove();
  };
  return {
    step: (name) => loading.receive({ phase: name }),
    spent: loading.spent,
    heading: (details) => screen.heading(headingOfDetails(details)),
    fail(name, error, file) {
      loading.receive({ error: advice(name, error), step: name, file });
      done();
      return Object.assign(error instanceof Error ? error : new Error(`${error}`), { shown: true });
    },
    done,
  };
}
