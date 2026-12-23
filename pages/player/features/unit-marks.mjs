// The small pictures over units, where the engine runs: LuaUI says which units are idle, wait,
// repeat their orders, hold their fire or destroy themselves, and which have a rank (skirmish/widgets/luaui-unit-marks.mjs)
// twice a second, and the renderer draws them. It draws only what the shown team sees.

import { feature } from "./manifest.mjs";
import { pollEvery } from "./polling.mjs";

const POLL_MS = 500;

const MARKS = {
  s: "selfDestruct",
  w: "waiting",
  z: "idle",
  h: "holdFire",
  f: "returnFire",
  r: "repeat",
  x: "rank",
};

const numberOf = (mark, digits) =>
  mark === "rank" ? { rank: Number(digits) } : { count: Number(digits) };

function marksOfUnit(id, letters) {
  return [...letters.matchAll(/([a-z])(\d*)/g)].map(([, letter, digits]) => ({
    id,
    mark: MARKS[letter],
    ...(digits ? numberOf(MARKS[letter], digits) : {}),
  }));
}

/** The renderer's marks of LuaUI's answer: "id letters id letters ...". */
export function marksOf({ marks }) {
  const words = marks === "" ? [] : marks.split(" ");
  return words.flatMap((word, i) => (i % 2 === 0 ? marksOfUnit(Number(word), words[i + 1]) : []));
}

function create({ viewer, query }) {
  let stopped = false;
  let shown = [];
  const show = (marks) => {
    shown = marks;
    viewer.setUnitMarks(marks);
  };
  const stopPolling = pollEvery(POLL_MS, async () => {
    const answer = await query("unitmarks").catch(() => null);
    if (!stopped && answer) show(marksOf(answer));
  });
  return {
    report: () => shown.map(({ id, mark, count, rank }) => [id, mark, count ?? rank ?? null]),
    stop() {
      stopped = true;
      stopPolling();
      show([]);
    },
  };
}

export const unitMarks = feature({
  id: "unitMarks",
  modes: ["replay", "skirmish"],
  devices: ["desktop", "phone"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
