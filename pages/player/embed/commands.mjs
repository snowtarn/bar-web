// What the page around the player may have done, through what the interface's own controls do. A
// command that cannot be obeyed throws a Refused, which the page is told as an error.

import { NO_FOG } from "../ui/camera-fog-model.mjs";
import { markMenu } from "../ui/gear-menu.mjs";
import { overviewOf } from "../ui/player-wiring.mjs";
import { lookAt, within } from "./camera-command.mjs";
import { Refused } from "./command-queue.mjs";
import { switchMinimap, switchOff } from "./parts.mjs";
import { playbackOf } from "./playback-command.mjs";
import { ICONS } from "./protocol.mjs";
import { frameOf } from "./state.mjs";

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

function follow(ctx, player) {
  if (player === null) return ctx.followCamera(null);
  const row = groupsOf(ctx)
    .flatMap((group) => group.rows)
    .find((r) => r.team === player);
  if (!row) throw new Refused(`there is no player ${player}`);
  if (row.cameraPlayer === null) throw new Refused(`player ${player} has no camera here`);
  ctx.followCamera(row.cameraPlayer);
}

function showSide(ctx, side) {
  if (side !== null && !groupsOf(ctx).some((group) => group.allyTeam === side))
    throw new Refused(`there is no side ${side}`);
  ctx.setView(side ?? NO_FOG);
}

function lookFreely(ctx, at) {
  ctx.followCamera(null);
  lookAt(ctx.viewer, at);
}

function setQuality({ quality }, name) {
  if (!quality.choices.includes(name)) throw new Refused(`there is no quality ${name}`);
  quality.choose(name);
}

const knownIcon = (name) => (ICONS.includes(name) ? name : null);

const placeOf = ({ x, z }) => (x === null || z === null ? null : { x, z });

function setTimeline(ctx, { groups, events }) {
  ctx.marks.set({
    groups: groups.map((group) => ({ ...group, icon: knownIcon(group.icon) })),
    events: events.map(({ seconds, player, ...event }) => ({
      ...event,
      frame: frameOf(ctx.transport, seconds),
      team: player,
      place: placeOf(event),
    })),
  });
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
    icon: knownIcon(icon),
    from: frame(from),
    to: frame(to),
    radius: within(radius ?? 0, { least: 0, most: MOST_RADIUS }),
  };
}

function setButtons(ctx, buttons) {
  ctx.extras.set(buttons.map((b) => ({ ...b, icon: knownIcon(b.icon) ?? "flag" })));
  ctx.refillMenu();
}

/** The commands by their message's name, on the interface's `ctx`; `teller`: the StateTeller. */
export function commandsOn(ctx, teller, clock = () => performance.now()) {
  const { transport } = ctx;
  const playback = playbackOn(ctx, clock);
  return {
    off: ({ parts }) => switchMinimap(ctx, switchOff(parts)),
    state: ({ topics }) => teller.follow(topics),
    play: () => playback({ paused: false }),
    pause: () => playback({ paused: true }),
    seek: ({ seconds }) => ctx.bar.seek(frameOf(transport, seconds)),
    speed: ({ speed }) => setSpeed(ctx, speed, playback),
    follow: ({ player }) => follow(ctx, player),
    fog: ({ side }) => showSide(ctx, side),
    camera: (at) => lookFreely(ctx, at),
    quality: ({ quality }) => setQuality(ctx, quality),
    timeline: (marks) => setTimeline(ctx, marks),
    buttons: ({ buttons }) => setButtons(ctx, buttons),
    markers: ({ markers }) => ctx.markers.set(markers.map((m) => markerOf(ctx, m))),
  };
}
