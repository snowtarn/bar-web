// What happened in a replay, as the Events panel lists it: the file's format
// (docs/replay-events.md), its names and the reader's check. The file says nothing of where its
// writer got it from, but for an optional credit.

export const EVENTS_FORMAT = "bar-replay-events";
export const EVENTS_VERSION = 1;

/** A unit's kind in the unit table. */
export const FACTORY = "factory";
export const COMMANDER = "commander";

const LISTS = ["units", "lost", "fights", "built", "given", "flown", "out"];
// Where a row names units of the table.
const UNIT_COLUMNS = { lost: [2, 6], built: [2], given: [7], flown: [2, 4] };

const rowsOf = (value) => (Array.isArray(value) ? value.filter(Array.isArray) : []);

function namesKnownUnits(list, units) {
  const columns = UNIT_COLUMNS[list] ?? [];
  return (row) => columns.every((c) => row[c] === null || row[c] === undefined || units[row[c]]);
}

const isSeries = (value, length) => Array.isArray(value) && value.length === length;

function checkedStats(stats) {
  const frames = stats?.frames;
  if (!Array.isArray(frames) || !Array.isArray(stats.teams)) return { frames: [], teams: [] };
  const whole = (t) =>
    ["metal", "damage", "killed", "lost"].every((name) => isSeries(t?.[name], frames.length));
  return { frames, teams: stats.teams.filter(whole) };
}

function checkedCredit(credit) {
  if (typeof credit?.name !== "string" || !/^https:\/\//.test(credit.url)) return null;
  return { name: credit.name, url: credit.url };
}

/** The file's content with every list there, or null when it is not one this page reads. */
export function checkedEvents(value) {
  if (value?.format !== EVENTS_FORMAT || value.version !== EVENTS_VERSION) return null;
  const lists = Object.fromEntries(LISTS.map((name) => [name, rowsOf(value[name])]));
  for (const name of LISTS)
    lists[name] = lists[name].filter(namesKnownUnits(name, rowsOf(value.units)));
  return { ...lists, stats: checkedStats(value.stats), credit: checkedCredit(value.credit) };
}
