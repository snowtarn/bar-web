// An item of the Events panel (model.mjs) in words: who did what, and a quieter detail.

import { amount } from "../../viewer/hud-model.mjs";

const FIRSTS = {
  factory: "first factory",
  "tier2-factory": "first tier 2 factory",
  "tier3-factory": "first tier 3 factory",
  "tier3-unit": "first tier 3 unit",
  nuke: "first nuclear weapon",
  antinuke: "first anti-nuke",
  fusion: "first fusion",
};
const PER_SECOND = 30;

const unitCount = (units) => `${units} ${units === 1 ? "unit" : "units"}`;
const counted = (units, unit) => (units === 1 && unit ? unit.shown : unitCount(units));

/** Whether a unit went to the other side. `allyOf(team)` is a team's ally team. */
export const isCapture = ({ team, to }, allyOf) => allyOf(team) !== allyOf(to);

// Each side's part, the harder hit first; nothing where only one side lost.
function sidesText(shares, { allyOf, allyName }) {
  const sides = new Map();
  for (const { team, metal } of shares)
    sides.set(allyOf(team), (sides.get(allyOf(team)) ?? 0) + metal);
  if (sides.size < 2) return "";
  return [...sides]
    .sort((a, b) => b[1] - a[1])
    .map(([ally, metal], i) => `${allyName(ally)}${i === 0 ? " lost" : ""} ${amount(metal)}`)
    .join(", ");
}

function killerText({ team, by, byUnit }, { teamName }) {
  if (by === null) return "";
  const unit = byUnit ? `, ${byUnit.shown}` : "";
  return by === team ? "by their own side" : `to ${teamName(by)}${unit}`;
}

function flightText({ by, frame, dropped }) {
  const transport = by ? `by ${by.shown}` : "";
  if (dropped === null) return transport;
  return `${transport} for ${Math.round((dropped - frame) / PER_SECOND)} s`.trim();
}

const TEXTS = {
  lost: (e, names) => ({ who: e.team, what: `lost ${e.unit.shown}`, detail: killerText(e, names) }),
  // with a team it is that player's part
  fight: (e, names) =>
    e.team === undefined
      ? { who: null, what: `Fight, ${unitCount(e.units)}`, detail: sidesText(e.shares, names) }
      : { who: e.team, what: `lost ${unitCount(e.units)}`, detail: "in a fight" },
  built: (e) => ({ who: e.team, what: `built ${e.unit.shown}`, detail: FIRSTS[e.first] ?? "" }),
  given: (e, names) => {
    const what = counted(e.units, e.unit);
    return isCapture(e, names.allyOf)
      ? { who: e.to, what: `captured ${what}`, detail: `from ${names.teamName(e.team)}` }
      : { who: e.team, what: `gave ${what}`, detail: `to ${names.teamName(e.to)}` };
  },
  flown: (e) => ({
    who: e.team,
    what: `flew ${e.units === 1 ? e.unit.shown : `${e.units} × ${e.unit.shown}`}`,
    detail: flightText(e),
  }),
  out: (e) => ({ who: e.team, what: "is out", detail: "" }),
};

/** {who: a team or null, what, detail, metal: "" where it says nothing}. */
export function itemText(item, names) {
  const worth = item.kind !== "flown" && item.metal > 0;
  return { metal: worth ? amount(item.metal) : "", ...TEXTS[item.kind](item, names) };
}
