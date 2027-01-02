// What the page around the player is told of the replay (protocol.mjs TOPICS), read from the
// interface's own state by its own rules: what the chosen fog hides here is not told either.

import { NO_FOG } from "../ui/camera-fog-model.mjs";
import { cameraPose } from "../ui/move-camera.mjs";
import { overviewOf } from "../ui/player-wiring.mjs";

const TELL_MS = 250;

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

const rounded = (value, digits = 2) => Number(value.toFixed(digits));

const timeOf = ({ transport }) => ({
  seconds: rounded(secondsOf(transport, transport.frame())),
  length: rounded(secondsOf(transport, transport.last)),
  speed: transport.speed(),
  paused: transport.paused(),
  seeking: transport.seeking(),
  ended: transport.atEnd(),
});

const rowsOf = (ctx) => overviewOf(ctx).allyTeams.flatMap((group) => group.rows);

function playersOf(ctx) {
  const colours = new Map(ctx.world().teams.map((team) => [team.id, hex(team.colour)]));
  return {
    players: rowsOf(ctx).map((row) => ({
      player: row.team,
      side: row.allyTeam,
      name: row.name.slice(0, 200),
      colour: colours.get(row.team),
      out: row.dead,
      camera: row.cameraPlayer !== null,
    })),
  };
}

const resourcesOf = ({ metal, energy }) => ({
  metal: rounded(metal.current, 1),
  metalStorage: rounded(metal.storage, 1),
  metalIncome: rounded(metal.income, 1),
  metalExpense: rounded(metal.expense, 1),
  energy: rounded(energy.current, 1),
  energyStorage: rounded(energy.storage, 1),
  energyIncome: rounded(energy.income, 1),
  energyExpense: rounded(energy.expense, 1),
});

// As the resource bars have it (player-view-model.mjs resourcePlayer): nobody who is out, nobody
// whose numbers are not known, and with a side's fog that side alone.
function economyOf(ctx) {
  const fog = ctx.wantedView ?? NO_FOG;
  return {
    players: rowsOf(ctx)
      .filter((row) => !row.dead && row.units !== null)
      .filter((row) => fog === NO_FOG || row.allyTeam === fog)
      .map((row) => ({ player: row.team, side: row.allyTeam, ...resourcesOf(row) })),
  };
}

function viewOf(ctx) {
  const { x, z, distance, yaw, pitch } = cameraPose(ctx.viewer);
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
    quality: ctx.quality.setting,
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
  view: viewOf,
  events: eventsOf,
};

/** What a topic says now, of the interface's `ctx`. */
export const stateOf = (topic, ctx) => TOPIC_STATE[topic](ctx);

/** Tells the topics asked for, each when it has changed. */
export class StateTeller {
  constructor(ctx, say) {
    Object.assign(this, { ctx, say, topics: new Map(), ended: false });
  }

  /** Exactly these from now on, each of them at once. */
  follow(names) {
    const known = names.filter((name) => Object.hasOwn(TOPIC_STATE, name));
    this.topics = new Map(known.map((name) => [name, null]));
    this.tell();
  }

  tell() {
    for (const [topic, before] of this.topics) this.#tellTopic(topic, before);
    this.#tellEnd();
  }

  #tellTopic(topic, before) {
    const state = stateOf(topic, this.ctx);
    const text = JSON.stringify(state);
    if (text === before) return;
    this.topics.set(topic, text);
    this.say(topic, state);
  }

  #tellEnd() {
    const ended = this.ctx.transport.atEnd();
    if (ended && !this.ended) this.say("ended", {});
    this.ended = ended;
  }

  start(every = setInterval) {
    every(() => this.tell(), TELL_MS);
  }
}
