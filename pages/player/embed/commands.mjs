// What the page around the player may have done, through what the interface's own controls do. A
// command that cannot be obeyed throws a Refused, which the page is told as an error.

import { NO_FOG } from "../ui/camera-fog-model.mjs";
import { markMenu } from "../ui/gear-menu.mjs";
import { goToMoment } from "../ui/go-to-moment.mjs";
import { PAGE } from "../ui/graph/own-marks.mjs";
import { choosePlayer, overviewOf } from "../ui/player-wiring.mjs";
import { lookAt, within } from "./camera-command.mjs";
import { Refused } from "./command-queue.mjs";
import { switchMinimap, switchOff } from "./parts.mjs";
import { playbackOf } from "./playback-command.mjs";
import { ICONS, SHAPES } from "./protocol.mjs";
import { frameOf, momentKey } from "./state.mjs";

const SPEED = { least: 0.25, most: 32 };
const groupsOf = (ctx) => overviewOf(ctx).allyTeams;

function playbackOn(ctx, clock) {
  const { transport } = ctx;
  return playbackOf(
    {
      now: () => ({ speed: ctx.wantedSpeed ?? transport.speed(), paused: transport.paused() }),
      set: ({ speed, paused }) => transport.setPlayback(speed, paused),
    },
    clock,
  );
}

function setSpeed(ctx, speed, playback) {
  ctx.wantedSpeed = within(speed, SPEED);
  playback({ speed: ctx.wantedSpeed });
  markMenu(ctx);
}

function rowOf(ctx, player) {
  const row = groupsOf(ctx)
    .flatMap((group) => group.rows)
    .find((r) => r.team === player);
  if (!row) throw new Refused(`there is no player ${player}`);
  return row;
}

// `toggle`: by the toggle rule (ui/toggle.mjs), which one value at a time cannot say: the same again
// goes back to the fog and the camera of before, whichever control changed them.
function follow(ctx, { player, toggle }) {
  if (player === null) return ctx.followCamera(null);
  const { cameraPlayer } = rowOf(ctx, player);
  if (cameraPlayer === null) throw new Refused(`player ${player} has no camera here`);
  if (toggle) ctx.chooseCamera(cameraPlayer);
  else ctx.followCamera(cameraPlayer);
}

function choose(ctx, player) {
  if (player !== null) rowOf(ctx, player);
  choosePlayer(ctx, player);
}

function showSide(ctx, { side, toggle }) {
  if (side !== null && !groupsOf(ctx).some((group) => group.allyTeam === side))
    throw new Refused(`there is no side ${side}`);
  if (!toggle) ctx.setView(side ?? NO_FOG);
  else if (side === null) ctx.toggleFog();
  else ctx.chooseFog(side);
}

function lookFreely(ctx, at) {
  ctx.followCamera(null);
  lookAt(ctx.viewer, at);
}

function setQuality({ quality }, name) {
  if (!quality.choices.includes(name)) throw new Refused(`there is no quality ${name}`);
  quality.choose(name);
}

const known = (names, name) => (names.includes(name) ? name : null);

const placeOf = ({ x, z }) => (x === null || z === null ? null : { x, z });

function toMoment(ctx, { id, seconds, ...at }) {
  const frame = frameOf(ctx.transport, seconds);
  return goToMoment(ctx, { key: momentKey(id), frame, place: placeOf(at) });
}

function setTimeline(ctx, { groups, events }, owner) {
  const marks = {
    groups: groups.map((group) => ({
      ...group,
      icon: known(ICONS, group.icon),
      shape: known(SHAPES, group.shape),
    })),
    events: events.map(({ seconds, player, ...event }) => ({
      ...event,
      frame: frameOf(ctx.transport, seconds),
      team: player,
      place: placeOf(event),
    })),
  };
  ctx.marks.set(marks, owner);
}

const MOST_RADIUS = 30_000;

function markerOf(ctx, { id, label, icon, colour, unit, from, to, radius, ...place }) {
  if (unit === null && !placeOf(place)) throw new Refused(`marker ${id} has no place and no unit`);
  const frame = (seconds) => (seconds === null ? null : frameOf(ctx.transport, seconds));
  return {
    id,
    label,
    colour,
    unit,
    place,
    icon: known(ICONS, icon),
    from: frame(from),
    to: frame(to),
    radius: within(radius ?? 0, { least: 0, most: MOST_RADIUS }),
  };
}

function setButtons(ctx, buttons, owner) {
  const shown = buttons.map((b) => ({ ...b, icon: known(ICONS, b.icon) ?? "flag" }));
  if (ctx.extras.set(shown, owner)) ctx.refillMenu();
}

/**
 * The commands by their message's name, on the interface's `ctx`; `teller`: the StateTeller;
 * `owner`: whose marks and buttons they set, the page's around or a part's (parts/host.mjs).
 */
export function commandsOn(ctx, teller, { clock = () => performance.now(), owner = PAGE } = {}) {
  const { transport } = ctx;
  const playback = playbackOn(ctx, clock);
  return {
    off: ({ parts }) => switchMinimap(ctx, switchOff(parts)),
    state: ({ topics }) => teller.follow(topics),
    play: () => playback({ paused: false }),
    pause: () => playback({ paused: true }),
    seek: ({ seconds }) => ctx.bar.seek(frameOf(transport, seconds)),
    speed: ({ speed }) => setSpeed(ctx, speed, playback),
    follow: (whom) => follow(ctx, whom),
    fog: (whose) => showSide(ctx, whose),
    choose: ({ player }) => choose(ctx, player),
    camera: (at) => lookFreely(ctx, at),
    quality: ({ quality }) => setQuality(ctx, quality),
    moment: (at) => toMoment(ctx, at),
    timeline: (marks) => setTimeline(ctx, marks, owner),
    buttons: ({ buttons }) => setButtons(ctx, buttons, owner),
    markers: ({ markers }) => ctx.markers.set(markers.map((m) => markerOf(ctx, m))),
  };
}
