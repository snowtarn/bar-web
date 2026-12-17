// Map pings and markers in the skirmish: the points allies draw, asked of the engine twice a
// second (it keeps what LuaUI's MapDrawCmd tells it) and shown on the minimap as fading rings.

import { feature } from "./manifest.mjs";
import { aliveMarks, markShape } from "./map-marks-model.mjs";

const POLL_MS = 500;

function create({ shapes, gameData }) {
  let marks = [];
  let last = 0; // the newest mark read
  let stopped = false;
  const poll = async () => {
    const answer = await gameData.query(`marks ${last}`).catch(() => null);
    if (stopped || !answer) return;
    last = answer.last ?? last;
    marks = aliveMarks(marks, answer, answer.frame ?? 0);
    shapes.set(
      "map-marks",
      marks.map((mark) => markShape(mark, answer.frame ?? 0)),
    );
  };
  const timer = setInterval(poll, POLL_MS);
  return {
    report: () => ({ marks: marks.map((m) => [m.x, m.z]) }),
    stop() {
      stopped = true;
      clearInterval(timer);
      shapes.clear("map-marks");
    },
  };
}

export const mapMarks = feature({
  id: "map-marks",
  modes: ["skirmish"],
  devices: ["desktop"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
