// What the page around the player is told of the replay (protocol.mjs TOPICS), read from the
// interface's own state by its own rules: what the chosen fog hides here is not told either.

import { NO_FOG } from "../ui/camera-fog-model.mjs";
import { cameraPose } from "../ui/move-camera.mjs";
import { overviewOf } from "../ui/player-wiring.mjs";
import { commandersBySide } from "./commanders.mjs";
import { resourcesOf, rounded } from "./resources.mjs";
import { TopicTeller } from "./topic-teller.mjs";
import { winnerOf } from "./winner.mjs";

const hex = ([r, g, b]) =>
  `#${[r, g, b]
    .map((part) =>
      Math.round(Math.min(1, Math.max(0, part)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export const secondsOf = ({ first, perSecond }, frame) => (frame - first) / perSecond;

/** The frame at `seconds`, within the recording. */
export const frameOf = ({ first, last, perSecond }, seconds) =>
  Math.min(last, Math.max(first, Math.round(first + seconds * perSecond)));

const MOMENT = "moment:";

/** What the interface's toggle rule calls the moment `id` of the command "moment". */
export const momentKey = (id) => MOMENT + id;

// The moment gone to, until the viewer goes elsewhere.
function momentOf({ seekToggle }) {
  const key = seekToggle.active?.key;
  return key?.startsWith(MOMENT) ? key.slice(MOMENT.length) : null;
}

const timeOf = ({ transport, seekToggle, stats }) => ({
  seconds: rounded(secondsOf(transport, transport.frame())),
  length: rounded(secondsOf(transport, transport.last)),
  speed: transport.speed(),
  paused: transport.paused(),
  seeking: transport.seeking(),
  ended: transport.atEnd(),
  firstFrame: transport.first,
  moment: momentOf({ seekToggle }),
  winner: transport.atEnd() ? winnerOf(stats) : null, // not before: it is what is still to come
});

function playersOf(ctx, overview) {
  const started = new Map((ctx.stats?.teams ?? []).map((t) => [t.team, t.name]));
  return {
    players: overview().rows.map((row) => ({
      player: row.team,
      side: row.allyTeam,
      name: row.name.slice(0, 200),
      colour: hex(row.rgb),
      out: row.dead,
      camera: row.cameraPlayer !== null,
      startName: started.get(row.team)?.slice(0, 200) || null,
      ai: row.ai,
    })),
    spectators: overview().spectators.map((name) => ({ name: name.slice(0, 200) })),
  };
}

const NO_DETAILS = { units: null, killed: null, lost: null };
const detailsOf = ({ units, killed, lost }) => ({ units, killed, lost });

function economyRow(row, chosen) {
  const details = row.team === chosen ? detailsOf(row) : NO_DETAILS;
  return { player: row.team, side: row.allyTeam, ...resourcesOf(row), ...details };
}

// Our own list of players shows these too, and no more of them than this.
function hiddenRow(row, chosen) {
  const expense = row.team === chosen ? {} : { metalExpense: null, energyExpense: null };
  return { ...economyRow(row, chosen), ...expense };
}

// `players`: nobody who is out, nobody whose numbers are not known, and with a side's fog that
// side alone.
function economyOf(ctx, overview) {
  const fog = ctx.wantedView ?? NO_FOG;
  const { frame } = overview();
  const plays = (row) => !row.dead && row.units !== null;
  const seen = (row) => plays(row) && (fog === NO_FOG || row.allyTeam === fog);
  const rows = overview().rows;
  const chosen = ctx.players?.expanded ?? null;
  return {
    seconds: frame === null ? null : rounded(secondsOf(ctx.transport, frame), 3),
    players: rows.filter(seen).map((row) => economyRow(row, chosen)),
    outOrHidden: rows.filter((row) => !seen(row)).map((row) => hiddenRow(row, chosen)),
  };
}

// With a side's fog that side's commanders and how many there are in all: what the game tells
// each side.
function gameOf(ctx, overview) {
  const { wind } = overview();
  const fog = ctx.wantedView ?? NO_FOG;
  const sides = ctx.viewer?.units ? commandersBySide(overview().rows, ctx.viewer) : null;
  return {
    wind: ctx.windKnown && wind !== null ? rounded(wind, 1) : null,
    commanders: sides?.reduce((sum, { commanders }) => sum + commanders, 0) ?? null,
    sides: sides?.filter(({ side }) => fog === NO_FOG || side === fog) ?? [],
  };
}

const NO_CAMERA = { x: 0, z: 0, distance: 0, yaw: 0, pitch: 0 };

function viewOf(ctx) {
  const { x, z, distance, yaw, pitch } = ctx.viewer ? cameraPose(ctx.viewer) : NO_CAMERA;
  const followed = ctx.cameras?.players.find((p) => p.player === ctx.followed);
  const fog = ctx.wantedView ?? NO_FOG;
  return {
    player: followed?.team ?? null,
    side: fog === NO_FOG ? null : fog,
    x: rounded(x, 0),
    z: rounded(z, 0),
    distance: rounded(distance, 0),
    yaw: rounded(yaw),
    pitch: rounded(pitch),
    quality: ctx.quality?.setting ?? "auto",
    spoilers: ctx.settings.spoilers,
    chosen: ctx.players?.expanded ?? null,
  };
}

// Told whole, as the bar shows the replay's marks whole.
const eventsOf = ({ stats, transport }) => ({
  events: (stats?.events ?? []).slice(0, 5000).map((event) => ({
    seconds: rounded(secondsOf(transport, event.frame)),
    kind: event.kind,
    player: event.team ?? null,
    side: event.allyTeam ?? null,
  })),
});

const TOPIC_STATE = {
  time: timeOf,
  players: playersOf,
  economy: economyOf,
  game: gameOf,
  view: viewOf,
  events: eventsOf,
};

/** What a topic says now, of the interface's `ctx`; `overview()` gives the players as shown. */
export const stateOf = (topic, ctx, overview = () => overviewOf(ctx)) =>
  TOPIC_STATE[topic](ctx, overview);

/** Tells the topics asked for, and the recording's end. */
export class StateTeller extends TopicTeller {
  constructor(ctx, say) {
    const round = { made: null }; // the overview is made once a round, when a topic needs it
    const overview = () => {
      round.made ??= overviewOf(ctx);
      return round.made;
    };
    const read = (topic) => () => stateOf(topic, ctx, overview);
    super(Object.fromEntries(Object.keys(TOPIC_STATE).map((name) => [name, read(name)])), say);
    Object.assign(this, { ctx, round, ended: false });
  }

  /** `players`: the overview of this moment, where it is made already. */
  tell(players = null) {
    this.round.made = players;
    super.tell();
    this.#tellEnd();
  }

  #tellEnd() {
    const ended = this.ctx.transport.atEnd();
    if (ended && !this.ended) this.say("ended", {});
    this.ended = ended;
  }
}
