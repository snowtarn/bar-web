// The graphs' data gathered while a game is simulated, in the form of
// a recording's stats.json (ui/graph/model.mjs reads it): per bin of game time the
// units each team has and the damage each ally team took, and the game's
// events. Bins not reached yet stay empty, so the graphs fill in as the game
// runs. A reader that skipped bins (a fast forward seek polls seldom) fills
// them: the unit count carries over, damage is spread over the skipped bins.
//   teamStates(frame, states)   the render interface's team states
//   statistics(frame, entries)  the engine's running team statistics:
//                               [{team, damageReceived, ...}], totals since the start;
//                               also the totals of SERIES per ally team and bin
//                               (series in stats.json: the graph's other metrics)
//   addEvents(events)           the engine's game events: [{frame, kind, allyTeam, team}]
// liveFeeder(source, live) reads all of them from a render interface (the
// engine viewer's renderer, or a recording's reader in tools/replay/src/stats).
// lastFrame() is the game's end as far as known, read for each result: a battle
// watched live grows its line as it goes on.

export const STATS_FORMAT = "bar-replay-stats";
export const STATS_VERSION = 1;

// The engine's team statistics kept per ally team and bin beside the
// damage taken: what the graph over the playback bar can show.
export const SERIES = [
  "damageDealt",
  "metalProduced",
  "energyProduced",
  "unitsKilled",
  "unitsDied",
  "unitsProduced",
];

// The render interface's game event kinds (GameEvent in RenderInterfaceLayout.h)
// as the graphs name them (ui/graph/model.mjs MARKER_LABELS).
const EVENT_KINDS = {
  1: "commander-died",
  2: "tier2",
  3: "tier3",
  4: "nuke",
  5: "team-died",
  6: "ally-eliminated",
};
const NO_TEAM = 255;
// Events about one unit (the commander, the first unit of a tier, a nuke's launcher).
const UNIT_EVENTS = new Set(["commander-died", "tier2", "tier3", "nuke"]);

// A game event of the render interface ({frame, kind, team, allyTeam, def, unitId}) as a marker, or null.
export function markerEvent(e) {
  const kind = EVENT_KINDS[e.kind];
  if (!kind) return null;
  const marker = { frame: e.frame, kind, allyTeam: e.allyTeam };
  if (e.team !== NO_TEAM) marker.team = e.team;
  // the unit it is about (a commander, a nuke's launcher): the bar's
  // marker moves the camera to it
  if (UNIT_EVENTS.has(kind) && e.unitId !== undefined) marker.unitId = e.unitId;
  return marker;
}

// The series at `index` of `lists`, made empty when it is not there yet.
function seriesOf(lists, index) {
  if (!lists[index]) lists[index] = [];
  return lists[index];
}

export class LiveStats {
  constructor({ lastFrame, firstFrame = 0, perSecond = 30, binFrames = perSecond }) {
    this.lastFrame = lastFrame;
    this.frames = { first: firstFrame, perSecond };
    this.binFrames = binFrames;
    this.teams = [];
    this.allyOf = new Map();
    this.unitsAlive = [];
    this.damageTaken = [];
    this.received = new Map(); // `${name}:${team}` -> {frame, total} at its last sample
    this.series = Object.fromEntries(SERIES.map((name) => [name, []]));
    this.events = [];
    this.chat = [];
    this.version = 0; // changes whenever something was added
  }

  // [{id, allyTeam, name, present, gaia}] (the render interface's team table)
  setTeams(teams) {
    this.teams = teams
      .filter((t) => t.present && !t.gaia)
      .map((t) => ({ team: t.id, allyTeam: t.allyTeam, name: t.name }));
    this.allyOf = new Map(this.teams.map((t) => [t.team, t.allyTeam]));
    this.version++;
  }

  binOf(frame) {
    return Math.max(0, Math.floor((frame - this.frames.first) / this.binFrames));
  }

  // states: {frame, teams: [{team, unitCount, ...}]} as viewer.teamStates() gives them
  teamStates(states) {
    if (!states || states.frame < 0) return;
    const bin = this.binOf(states.frame);
    for (const t of states.teams) {
      if (!this.allyOf.has(t.team)) continue;
      const series = seriesOf(this.unitsAlive, t.team);
      const carried = series.length > 0 ? series[series.length - 1] : 0;
      while (series.length < bin) series.push(carried);
      series[bin] = t.unitCount;
    }
    this.version++;
  }

  // What each team's running totals grew by since its last sample, spread over
  // the bins in between: the damage received per ally team (damageTaken) and
  // the SERIES per ally team.
  statistics(frame, entries) {
    for (const entry of entries) {
      const ally = this.allyOf.get(entry.team);
      if (ally === undefined) continue;
      this.grow("damageReceived", entry, frame, this.damageTaken, ally);
      for (const name of SERIES)
        if (entry[name] !== undefined) this.grow(name, entry, frame, this.series[name], ally);
    }
    this.version++;
  }

  grow(name, entry, frame, lists, ally) {
    const key = `${name}:${entry.team}`;
    const last = this.received.get(key) ?? { frame: this.frames.first, total: 0 };
    this.received.set(key, { frame, total: entry[name] });
    const amount = entry[name] - last.total;
    if (frame <= last.frame || amount <= 0) return;
    this.spread(seriesOf(lists, ally), last.frame, frame, amount);
  }

  // Adds `amount` to `series`' bins over frames [from, to), evenly.
  spread(series, from, to, amount) {
    const [a, b] = [this.binOf(from), this.binOf(to - 1)];
    const share = amount / (b - a + 1);
    for (let bin = a; bin <= b; bin++) {
      while (series.length <= bin) series.push(0);
      series[bin] += share;
    }
  }

  addEvents(events) {
    if (events.length === 0) return;
    this.events.push(...events);
    this.version++;
  }

  setChat(lines) {
    this.chat = lines;
    this.version++;
  }

  // The stats.json form (a fresh object: graphs redraw when it changes).
  result() {
    const dense = (list, length) => Array.from({ length }, (_, i) => list[i] ?? []);
    const teamCount = Math.max(0, ...this.teams.map((t) => t.team + 1));
    const allyCount = Math.max(0, ...this.teams.map((t) => t.allyTeam + 1));
    return {
      format: STATS_FORMAT,
      version: STATS_VERSION,
      frames: {
        first: this.frames.first,
        last: this.lastFrame(),
        perSecond: this.frames.perSecond,
      },
      binFrames: this.binFrames,
      teams: this.teams,
      unitsAlive: dense(this.unitsAlive, teamCount),
      damageTaken: dense(this.damageTaken, allyCount),
      series: Object.fromEntries(SERIES.map((name) => [name, dense(this.series[name], allyCount)])),
      events: [...this.events],
      chat: this.chat,
    };
  }
}

// A function that reads what is new from `source` into `live` (call it as
// often as wanted): the units from the team states, the damage from the
// engine's team statistics and the markers from its game event log.
//   source: {teams() (the same array until the table changes), teamStates(),
//            teamStatistics(), gameEvents(from)}, as the renderer's Viewer has them
export function liveFeeder(source, live) {
  const seen = { teams: null, statesFrame: -1, statisticsFrame: -1, events: 0 };
  return () => {
    const teams = source.teams();
    if (teams && teams !== seen.teams) {
      seen.teams = teams;
      live.setTeams(teams);
    }
    const states = source.teamStates();
    if (states && states.frame !== seen.statesFrame) {
      seen.statesFrame = states.frame;
      live.teamStates(states);
    }
    const statistics = source.teamStatistics();
    if (statistics && statistics.frame >= 0 && statistics.frame !== seen.statisticsFrame) {
      seen.statisticsFrame = statistics.frame;
      live.statistics(statistics.frame, statistics.teams);
    }
    const log = source.gameEvents(seen.events);
    if (log && log.events.length > 0) {
      seen.events += log.events.length;
      live.addEvents(log.events.map(markerEvent).filter(Boolean));
    }
  };
}
