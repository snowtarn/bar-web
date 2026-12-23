// The marks drawn over a dump's units that a dump does not hold (unitmarks=1): by turns each of
// them, some together, and none.

const TURNS = [
  [{ mark: "idle" }],
  [{ mark: "waiting" }],
  [{ mark: "repeat" }],
  [{ mark: "holdFire" }],
  [{ mark: "returnFire" }],
  [{ mark: "selfDestruct", count: 3 }],
  [{ mark: "rank", rank: 8 }],
  [{ mark: "selfDestruct" }, { mark: "waiting" }, { mark: "holdFire" }, { mark: "repeat" }],
  [],
];

export const unitMarks = (ids) =>
  ids.flatMap((id, i) => TURNS[i % TURNS.length].map((mark) => ({ id, ...mark })));
