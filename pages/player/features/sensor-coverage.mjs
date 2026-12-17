// Radar and jammer cover on the minimap (a feature), drawn by coverage-model.mjs.
// Ranges are the engine's definitions in a skirmish, else a guess (range-sources.mjs).

import { coverageShapes } from "./coverage-model.mjs";
import { canvasPoint, groundUnder } from "./ground.mjs";
import { feature } from "./manifest.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import { engineSources, guessedSources, worldOf } from "./range-sources.mjs";

const REFRESH_MS = 250;

export function placingNow({ mode, viewer, canvas }, pointer) {
  if (mode?.state.kind !== "build" || !pointer) return null;
  const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
  const ground = groundUnder(viewer, pointer, viewport);
  return ground ? { def: mode.state.def, x: ground[0], z: ground[2] } : null;
}

function create(context) {
  const { viewer, shapes, canvas, read, gameData } = context;
  const settings = sharedRangeSettings();
  const sources = gameData ? engineSources(gameData) : guessedSources(viewer, read);
  let pointer = null;
  let made = [];
  const refresh = () => {
    made = settings.isOn("sensorcover")
      ? coverageShapes(worldOf(viewer, sources), placingNow(context, pointer))
      : [];
    shapes.set("coverage", made);
  };
  const follow = (e) => {
    pointer = canvasPoint(canvas, e);
    if (context.mode?.state.kind === "build") refresh();
  };
  canvas.addEventListener("pointermove", follow);
  settings.onChange((name) => name === "sensorcover" && refresh());
  refresh();
  const timer = setInterval(refresh, REFRESH_MS);
  return {
    // Unit id -1 is the building at the pointer.
    report: () => ({ discs: made.map((s) => [s.unit, s.rx]) }),
    stop() {
      clearInterval(timer);
      canvas.removeEventListener("pointermove", follow);
      shapes.clear("coverage");
    },
  };
}

export const sensorCoverage = feature({
  id: "sensor-coverage",
  modes: ["replay", "recorded", "skirmish", "scenario"],
  devices: ["desktop"],
  parts: ["overlay", "settings"],
  create,
});
