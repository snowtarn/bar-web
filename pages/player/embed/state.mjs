// What the page around the player is told of the replay (protocol.mjs TOPICS), read from the
// interface's own state by its own rules: what the chosen fog hides here is not told either.

import { NO_FOG } from "../ui/camera-fog-model.mjs";
import { cameraPose } from "../ui/move-camera.mjs";
import { overviewOf } from "../ui/player-wiring.mjs";
import { resourcesOf, rounded } from "./resources.mjs";
import { TopicTeller } from "./topic-teller.mjs";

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

const timeOf = ({ transport, seekToggle }) => ({
  seconds: rounded(secondsOf(transport, transport.frame())),
  length: rounded(secondsOf(transport, transport.last)),
  speed: transport.speed(),
  paused: transport.paused(),
  seeking: transport.seeking(),
  ended: transport.atEnd(),
  firstFrame: transport.first,
  moment: momentOf({ seekToggle }),
});

const rowsOf = (ctx) => overviewOf(ctx).allyTeams.flatMap((group) => group.rows);

function playersOf(ctx) {
  const started = new Map((ctx.stats?.teams ?? []).map((t) => [t.team, t.name]));
  const colours = new Map(ctx.world().teams.map((team) => [team.id, hex(team.colour)]));
  return {
    players: rowsOf(ctx).map((row) => ({
      player: row.team,
      side: row.allyTeam,
      name: row.name.slice(0, 200),
      colour: colours.get(row.team),
      out: row.dead,
      camera: row.cameraPlayer !== null,
      startName: started.get(row.team)?.slice(0, 200) || null,
    })),
  };
}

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

/** Tells the topics asked for, and the recording's end. */
export class StateTeller extends TopicTeller {
  constructor(ctx, say) {
    const read = (topic) => () => stateOf(topic, ctx);
    super(Object.fromEntries(Object.keys(TOPIC_STATE).map((name) => [name, read(name)])), say);
    Object.assign(this, { ctx, ended: false });
  }

  tell() {
    super.tell();
    this.#tellEnd();
  }

  #tellEnd() {
    const ended = this.ctx.transport.atEnd();
    if (ended && !this.ended) this.say("ended", {});
    this.ended = ended;
  }
}
