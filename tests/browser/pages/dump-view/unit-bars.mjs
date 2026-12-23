// The bars drawn over a dump's units that a dump does not hold (unitbars=1): by turns a shield's,
// a reload, a stockpile, a capture, all of them, and none.

const bars = (id, frame) => [
  { id, bar: "shield", value: 0.62 },
  { id, bar: "reload", value: [frame - 90, frame + 150] },
  { id, bar: "stockpile", value: 3.4 },
  { id, bar: "capture", value: 0.27 },
];
const TURNS = 6;

export function unitBars(ids, frame) {
  return ids.flatMap((id, i) => {
    const turn = i % TURNS;
    const all = bars(id, frame);
    return turn === TURNS - 1 ? [] : (all[turn] ?? all);
  });
}
