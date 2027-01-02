// The player overview's values: one group per ally team, a row per team with resources, units
// and a followable camera, spectators at the end. Plain values; player-view.mjs draws them.

import { amount } from "../viewer/hud-model.mjs";
import { cssColour } from "./colour.mjs";
import { allyTeamName, unnamedTeamName } from "./team-name.mjs";

export function resourceBar({ current, storage, income, expense }) {
  const room = Math.max(0, storage);
  return {
    current,
    storage: room,
    fill: room > 0 ? Math.min(1, Math.max(0, current / room)) : 0,
    income,
    expense,
  };
}

const NO_RESOURCE = { current: 0, storage: 0, income: 0, expense: 0 };

export function sumBars(bars) {
  const sum = (key) => bars.reduce((s, b) => s + b[key], 0);
  return resourceBar({
    current: sum("current"),
    storage: sum("storage"),
    income: sum("income"),
    expense: sum("expense"),
  });
}

// colour: [r, g, b], 0..1.
export function inkOn([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.55 ? "#000" : "#fff";
}

function cameraPlayerOf(team, cameras) {
  const camera = cameras?.players.find((p) => p.team === team) ?? null;
  return camera && (cameras.samples[camera.player]?.length ?? 0) > 0 ? camera.player : null;
}

function teamRow(team, players, state, statistic, cameras) {
  const own = players.filter((p) => p.team === team.id);
  return {
    team: team.id,
    allyTeam: team.allyTeam,
    name:
      own.length > 0 ? own.map((p) => p.name).join(", ") : team.name || unnamedTeamName(team.id),
    ai: team.ai,
    colour: cssColour(team.colour),
    ink: inkOn(team.colour),
    dead: state?.dead ?? false,
    metal: resourceBar(state?.metal ?? NO_RESOURCE),
    energy: resourceBar(state?.energy ?? NO_RESOURCE),
    units: state ? state.unitCount : null,
    killed: statistic ? statistic.unitsKilled : null,
    lost: statistic ? statistic.unitsDied : null,
    cameraPlayer: cameraPlayerOf(team.id, cameras),
  };
}

// `viewAllyTeam`: the ally team whose view is shown (-1: all).
export function playerOverview(world, viewAllyTeam = -1) {
  const { teams, players, states, statistics, cameras } = world;
  const playing = (players ?? []).filter((p) => p.present !== false && !p.spectator);
  const groups = new Map();
  for (const team of teams) {
    if (!team.present || team.gaia) continue;
    const row = teamRow(team, playing, states?.teams[team.id], statistics?.teams[team.id], cameras);
    if (!groups.has(team.allyTeam)) groups.set(team.allyTeam, []);
    groups.get(team.allyTeam).push(row);
  }
  let number = 0;
  const allyTeams = [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([allyTeam, rows]) => ({
      allyTeam,
      label: allyTeamName(allyTeam),
      viewing: allyTeam === viewAllyTeam,
      dead: rows.every((r) => r.dead),
      metal: sumBars(rows.map((r) => r.metal)),
      energy: sumBars(rows.map((r) => r.energy)),
      rows: rows.map((r) => ({ ...r, number: ++number })),
    }));
  const spectators = (players ?? [])
    .filter((p) => p.present !== false && p.spectator)
    .map((p) => p.name);
  return { allyTeams, spectators, viewingAll: viewAllyTeam < 0 };
}

export function rowOf(overview, team) {
  for (const g of overview.allyTeams) for (const r of g.rows) if (r.team === team) return r;
  return null;
}

// `asked`: the link has resources=1, so the first living player's until one is chosen.
function chosenRow(rows, { followed, expanded, asked = false }) {
  if (followed !== null) return rows.find((r) => r.cameraPlayer === followed);
  const open = rows.find((r) => r.team === expanded);
  return open ?? (asked ? rows.find((r) => !r.dead) : undefined);
}

// The row whose metal and energy the bars at the top show: the followed player's, or else the
// expanded one's within the chosen fog. Null when neither viewer nor link chose, so that no one's
// numbers are taken for another's, for a player who is out or whose numbers are not known, and
// where the bars are off (`shown`: settings.mjs resourcesOn).
export function resourcePlayer(overview, { shown, ...choice }) {
  if (!shown) return null;
  const rows = overview.allyTeams
    .filter((group) => overview.viewingAll || group.viewing)
    .flatMap((group) => group.rows);
  const row = chosenRow(rows, choice);
  return row && !row.dead && row.units !== null ? row : null;
}

// Count live units, not players: commanders can die, change hands or be resurrected.
// An ally team's fog must not give away the number on the other side.
export function commanderCounts({ allyTeams, viewingAll }, allyTeam, { units, unitDefs }) {
  const sides = new Map();
  for (const group of allyTeams) {
    for (const row of group.rows) sides.set(row.team, group.allyTeam);
  }
  let allies = 0;
  let enemies = 0;
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    if (!unitDefs[units.def(id)]?.commander) continue;
    const side = sides.get(units.team(id));
    if (side === allyTeam) allies++;
    else if (side !== undefined) enemies++;
  }
  return { allies, enemies: viewingAll && allyTeams.length > 1 ? enemies : null };
}

// Keep four-digit storage capacities and small differences in early-game rates visible.
const stored = (n) => (n < 9999.5 ? `${Math.round(n)}` : amount(n));
const rate = (n) => (n < 99.95 ? n.toFixed(1) : amount(n));

// The amount stored takes its capacity's width, so that a digit more or less moves nothing.
const FIGURE_SPACE = "\u2007";
function storedOf(current, storage) {
  const capacity = stored(storage);
  return `${stored(current).padStart(capacity.length, FIGURE_SPACE)} / ${capacity}`;
}

// Without "-0.0": a loss too small to show has no sign of its own.
function netOf(income, expense) {
  const size = rate(Math.abs(income - expense));
  return `${income < expense && size !== "0.0" ? "−" : "+"}${size}`;
}

export function resourceFigures({ current, storage, income, expense }) {
  return {
    net: netOf(income, expense),
    stored: storedOf(current, storage),
    income: `+${rate(income)}/s`,
    expense: `−${rate(expense)}/s`,
  };
}
