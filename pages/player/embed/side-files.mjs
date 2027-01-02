// What a recording's JSON files must look like before the interface reads them: those come from
// strangers, and the interface's own come from our tools and are taken at their word. A file that
// is not as it should be counts as not there. The index (manifest.json) is the stream reader's to
// check, and the lists of the game's files say only what to ask for.

const MAX_TEAMS = 256;
const MAX_EVENTS = 20_000;
const MAX_LINES = 50_000;
const MAX_BINS = 1 << 20;
const MAX_PARTS = 20_000;
const MAX_TEXT = 2000;

const isNumber = Number.isFinite;
const isWhole = (v) => Number.isSafeInteger(v) && v >= 0;
const isText = (v) => typeof v === "string" && v.length <= MAX_TEXT;
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isAbsent = (v) => v === undefined || v === null;

const listOf = (is, most) => (v) => Array.isArray(v) && v.length <= most && v.every(is);
const recordOf = (fields) => (v) =>
  isRecord(v) && Object.entries(fields).every(([name, is]) => is(v[name]));
const maybe = (is) => (v) => isAbsent(v) || is(v);

const isSeries = listOf(listOf(isNumber, MAX_BINS), MAX_TEAMS);

const isStats = recordOf({
  frames: recordOf({ first: isWhole, last: isWhole, perSecond: (v) => isNumber(v) && v > 0 }),
  binFrames: (v) => isNumber(v) && v >= 1,
  teams: listOf(recordOf({ team: isWhole, allyTeam: isWhole, name: maybe(isText) }), MAX_TEAMS),
  unitsAlive: isSeries,
  damageTaken: isSeries,
  series: maybe((v) => isRecord(v) && Object.values(v).every(isSeries)),
  events: listOf(
    recordOf({
      frame: isWhole,
      kind: isText,
      team: (v) => v === undefined || isWhole(v),
      allyTeam: (v) => v === undefined || isWhole(v),
      unitId: (v) => v === undefined || isWhole(v),
    }),
    MAX_EVENTS,
  ),
  chat: maybe(
    listOf(recordOf({ frame: isWhole, from: isText, to: maybe(isText), text: isText }), MAX_LINES),
  ),
});

const binsOf = ({ frames, binFrames }) => (frames.last - frames.first) / binFrames;

const isPose = (v) => Array.isArray(v) && v.length === 6 && v.every(isNumber);

const isCameras = recordOf({
  players: listOf(recordOf({ player: isWhole, team: isWhole, name: isText }), MAX_TEAMS),
  samples: (v) => isRecord(v) && Object.values(v).every(listOf(isPose, 1 << 20)),
});

const isCursorIndex = recordOf({
  perSecond: (v) => isNumber(v) && v > 0,
  partFrames: (v) => isNumber(v) && v >= 1,
  lastFrame: isWhole,
  players: listOf(isWhole, MAX_TEAMS),
  parts: listOf(recordOf({ file: isText, firstFrame: isWhole, frames: isWhole }), MAX_PARTS),
});

const isFileList = recordOf({
  files: listOf(recordOf({ path: isText, url: isText, group: isText, bytes: isWhole }), MAX_LINES),
});

const isPhoneSet = recordOf({
  textures: (v) =>
    isRecord(v) &&
    Object.values(v).every(
      recordOf({
        variants: listOf(recordOf({ format: isText, size: isText, url: isText }), 100),
      }),
    ),
});

const CHECKS = {
  "stats.json": (v) => isStats(v) && binsOf(v) <= MAX_BINS,
  "cameras.json": isCameras,
  "cursors/index.json": isCursorIndex,
  "assets.json": isFileList,
  "phone-textures.json": isPhoneSet,
};

/** The file's bytes if it is sound or nobody checks it here, else null. */
export function soundSideFile(name, bytes) {
  const check = CHECKS[name];
  if (!check) return bytes;
  try {
    if (check(JSON.parse(new TextDecoder().decode(bytes)))) return bytes;
  } catch {
    // no JSON at all
  }
  console.warn(`${name} is not as a recording's should be: left out`);
  return null;
}
