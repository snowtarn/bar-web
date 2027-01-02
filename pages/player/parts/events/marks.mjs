// The few events that are marked on the timeline, in groups of the panel's own.

const GROUPS = [
  { id: "dear-loss", label: "Expensive loss", shape: "triangle-down" },
  { id: "commander-flown", label: "Commander flown", shape: "chevron" },
  { id: "large-gift", label: "Large gift or capture", shape: "arrow" },
];

const LOSS_METAL = 5000;
const GIFT_METAL = 3000;
const MOST = 10; // of a kind, the dearest
const LEAVING_FRAMES = 10 * 30; // what a player who goes out leaves to others is no gift

function dearest(items) {
  return [...items].sort((a, b) => b.metal - a.metal).slice(0, MOST);
}

const mark = (kind, what) => (item) => ({
  ...{ kind, frame: item.frame, team: item.team, what: what(item) },
  ...(item.place ? { place: item.place } : {}),
});

function isLeaving({ team, frame }, outs) {
  return outs.some((o) => o.team === team && Math.abs(o.frame - frame) <= LEAVING_FRAMES);
}

/** The marks from the panel's lists (model.mjs eventLists). */
export function eventMarks({ losses, given, flown, highlights }) {
  const outs = highlights.filter((item) => item.kind === "out");
  const lost = losses.filter(
    (l) => l.kind === "lost" && !l.unit.commander && l.metal >= LOSS_METAL,
  );
  const gifts = given.filter((g) => g.metal >= GIFT_METAL && !isLeaving(g, outs));
  return [
    ...dearest(lost).map(mark("dear-loss", (l) => l.unit.shown)),
    ...dearest(flown.filter((f) => f.unit.commander)).map(mark("commander-flown", () => "")),
    ...dearest(gifts).map(mark("large-gift", (g) => `${g.units} units`)),
  ];
}

function timelineEvent({ kind, frame, team, what, place }, number, secondsOf) {
  const { label } = GROUPS.find((group) => group.id === kind);
  return {
    ...{ id: `${kind}:${number}`, group: kind, seconds: secondsOf(frame), player: team, ...place },
    label: what ? `${label}, ${what}` : label,
  };
}

/** The message that puts the marks on the timeline. `secondsOf(frame)`: the recording's time. */
export function timelineOf(marks, secondsOf) {
  return {
    groups: GROUPS.filter((group) => marks.some((m) => m.kind === group.id)),
    events: marks.map((m, i) => timelineEvent(m, i, secondsOf)),
  };
}
