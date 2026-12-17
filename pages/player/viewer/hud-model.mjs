// What the viewer's own interface shows (info panel, minimap) as plain values, apart from the DOM.

import { allyTeamName } from "../ui/team-name.mjs";

const GAME_FPS = 30;

export function amount(x) {
  const a = Math.abs(x);
  if (a >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${Math.round(x / 1e3)}k`;
  if (a >= 1e3) return `${(x / 1e3).toFixed(1)}k`;
  return `${Math.round(x)}`;
}

// Command ids (engine: Sim/Units/CommandAI/Command.h) as BAR's panel words them.
const COMMAND_NAMES = {
  0: "Stopped",
  5: "Waiting",
  10: "Moving",
  15: "Patrolling",
  16: "Fighting",
  20: "Attacking",
  21: "Attacking an area",
  25: "Guarding",
  40: "Repairing",
  75: "Loading",
  80: "Unloading",
  90: "Reclaiming",
  105: "Firing its special weapon",
  110: "Restoring",
  125: "Resurrecting",
  130: "Capturing",
};

const defName = (unitDefs, def) => unitDefs[def]?.name || `#${def}`;

// Unit definitions with BAR's English names and descriptions (language/en/units.json); `internal` keeps the definition's own name.
export function withEnglishNames(unitDefs, language) {
  const names = language?.units?.names ?? {};
  const descriptions = language?.units?.descriptions ?? {};
  return unitDefs.map((d) => ({
    ...d,
    internal: d.name,
    name: names[d.name] ?? d.name,
    description: descriptions[d.name] ?? "",
  }));
}

export function doingText(details, unitDefs, names = {}) {
  const first = details?.commands[0];
  if (!first) return details?.buildeeId != null ? "Building" : "Idle";
  if (first.id < 0) return `Building ${names[-first.id] ?? defName(unitDefs, -first.id)}`;
  return COMMAND_NAMES[first.id] ?? `Command ${first.id}`;
}

export function buildQueue(details, unitDefs) {
  const rows = [];
  for (const c of details?.commands ?? []) {
    if (c.id >= 0) continue;
    const def = -c.id;
    const last = rows[rows.length - 1];
    if (last && last.def === def) last.count++;
    else
      rows.push({
        def,
        name: defName(unitDefs, def),
        picture: picturePath(unitDefs, def),
        count: 1,
      });
  }
  return rows;
}

// buildPic, else BAR's convention unitpics/<name>.dds.
function picturePath(unitDefs, def, details = null) {
  if (details?.buildPic) return details.buildPic;
  const internal = unitDefs[def]?.internal ?? unitDefs[def]?.name;
  return internal ? `unitpics/${internal}.dds` : null;
}

export function unitKind(d) {
  if (!d) return null;
  if (d.commander) return "Commander";
  if (d.canFly) return "Aircraft";
  if (d.building) return "Building";
  return "Mobile unit";
}

// BAR's English description, else the tooltip unless it is only the internal name.
function descriptionOf(d, own) {
  if (d?.description) return d.description;
  const tooltip = own?.tooltip ?? "";
  return tooltip && tooltip !== (d?.internal ?? d?.name) ? tooltip : "";
}

// The panel for one selected unit. `owner`: {name, colour, team} (team: its ally team's name), or null.
export function unitPanel(unit, unitDefs, details, owner = null) {
  const own = details?.found && details.unitId === unit.id ? details : null;
  const d = unitDefs[unit.def];
  const maxHealth = own?.maxHealth ?? null;
  return {
    id: unit.id,
    def: unit.def,
    team: unit.team,
    owner,
    name: own?.humanName || defName(unitDefs, unit.def),
    description: descriptionOf(d, own),
    picture: picturePath(unitDefs, unit.def, own),
    techLevel: d?.techLevel || null,
    kind: unitKind(d),
    healthFraction: unit.health,
    health: maxHealth !== null ? Math.round(own.health) : null,
    maxHealth: maxHealth !== null ? Math.round(maxHealth) : null,
    buildProgress: unit.built < 1 ? unit.built : null,
    experience: own ? own.experience : null,
    doing: own ? doingText(own, unitDefs) : null,
    orders: own?.commandCount ?? null,
    stunned: own?.stunned ?? false,
    cloaked: own?.cloaked ?? false,
    building:
      own?.buildeeId != null
        ? { name: defName(unitDefs, own.buildeeDefId), progress: own.buildeeProgress }
        : null,
    queue: own?.factory ? buildQueue(own, unitDefs) : [],
    metal: own ? { make: own.metalMake, use: own.metalUse } : null,
    energy: own ? { make: own.energyMake, use: own.energyUse } : null,
  };
}

const FLOW_SHOWN = 0.05; // smaller flows would read 0.0

export function unitFacts(p) {
  const facts = [];
  if (p.techLevel) facts.push(["Tech", `T${p.techLevel}`]);
  if (p.kind && p.kind !== p.description) facts.push(["Kind", p.kind]);
  if (p.experience !== null) facts.push(["Experience", p.experience.toFixed(2)]);
  if (p.orders !== null) facts.push(["Orders", String(p.orders)]);
  // only for units that make or use the resource: no rows of zeros
  const flow = (label, r) => {
    const parts = [];
    if (r && r.make >= FLOW_SHOWN) parts.push(`+${r.make.toFixed(1)}`);
    if (r && r.use >= FLOW_SHOWN) parts.push(`−${r.use.toFixed(1)}`);
    if (parts.length > 0) facts.push([label, parts.join(" ")]);
  };
  flow("Metal", p.metal);
  flow("Energy", p.energy);
  if (p.stunned) facts.push(["State", "Paralysed"]);
  if (p.cloaked) facts.push(["State", "Cloaked"]);
  return facts;
}

// The ally teams of the units by name and in order; "" when none is known.
export function teamsText(units, allyTeamOf) {
  const known = units.map((u) => allyTeamOf(u.team)).filter((a) => a !== undefined);
  return [...new Set(known)]
    .sort((a, b) => a - b)
    .map(allyTeamName)
    .join(", ");
}

function groupRows(units, unitDefs) {
  const byDef = new Map();
  for (const u of units) {
    const row = byDef.get(u.def) ?? {
      def: u.def,
      name: defName(unitDefs, u.def),
      picture: picturePath(unitDefs, u.def),
      count: 0,
      health: 0,
      ids: [],
    };
    row.count++;
    row.health += u.health;
    row.ids.push(u.id);
    byDef.set(u.def, row);
  }
  return [...byDef.values()]
    .sort((a, b) => b.count - a.count || a.def - b.def)
    .map((r) => ({ ...r, health: r.health / r.count }));
}

function byAllyTeam(units, allyTeamOf) {
  const teams = new Map();
  for (const u of units) {
    const ally = allyTeamOf(u.team) ?? null;
    teams.set(ally, [...(teams.get(ally) ?? []), u]);
  }
  const order = (ally) => ally ?? Infinity;
  return [...teams]
    .sort(([a], [b]) => order(a) - order(b))
    .map(([ally, members]) => ({ ally, units: members }));
}

// Units grouped by team: a header per ally team (only when several), then its rows per
// definition (most first). A tap narrows the selection to a row's ids within that team.
export function groupPanel(units, unitDefs, allyTeamOf = () => undefined) {
  const teams = byAllyTeam(units, allyTeamOf);
  const items = teams.flatMap(({ ally, units: members }) => {
    const key = `${ally}`;
    const rows = groupRows(members, unitDefs).map((r) => ({ ...r, key: `${key}:${r.def}` }));
    if (teams.length < 2) return rows;
    const name = ally === null ? "Other" : allyTeamName(ally);
    return [{ key: `team:${key}`, header: true, name, count: members.length }, ...rows];
  });
  return { count: units.length, teams: teamsText(units, allyTeamOf), items };
}

// Minimap pixels (top left, drawn w x h) to world (x, z) on the map, in elmos.
export function fromMinimap(px, py, map, w, h) {
  return [
    (Math.min(w, Math.max(0, px)) / w) * map.width,
    (Math.min(h, Math.max(0, py)) / h) * map.height,
  ];
}

export function gameSeconds(frame) {
  return Math.max(0, Math.floor(frame / GAME_FPS));
}
