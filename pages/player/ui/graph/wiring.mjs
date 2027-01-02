// The graph on the page: label names and colours, the metric chosen and kept, the menu's metric
// buttons, and a marker's seek to just before its event.

import { remember, stored } from "../../../shared/settings-store.mjs";
import { cssColour } from "../colour.mjs";
import { goToMoment } from "../go-to-moment.mjs";
import { seekByToggle } from "../seeks.mjs";
import { readLink } from "../share-link.mjs";
import { allyTeamName, unnamedTeamName } from "../team-name.mjs";
import { availableMetrics, DEFAULT_METRIC } from "./metrics.mjs";

const STORE_KEY = "graph";
const EVENT_LEAD_SECONDS = 5;

export function startMetric() {
  return (
    readLink(new URLSearchParams(location.search)).graph ?? stored(STORE_KEY) ?? DEFAULT_METRIC
  );
}

export function rememberMetric(id) {
  remember(STORE_KEY, id);
}

export function barNames(ctx) {
  const teamInfo = (team) => ctx.world().teams.find((t) => t.id === team);
  return {
    teamName: (team) => {
      const player = (ctx.world().players ?? []).find((p) => p.team === team && !p.spectator);
      return player?.name ?? teamInfo(team)?.name ?? unnamedTeamName(team);
    },
    allyName: allyTeamName,
    teamColour: (team) => {
      const t = teamInfo(team);
      return t ? cssColour(t.colour) : "#ccc";
    },
  };
}

function cameraToUnit(ctx, id) {
  const { viewer } = ctx;
  if (!viewer?.units.ids().includes(id)) return false;
  const [x, , z] = viewer.units.position(id);
  viewer.camera.target[0] = x;
  viewer.camera.target[2] = z;
  viewer.camera.target[1] = viewer.groundHeight?.(x, z) ?? viewer.camera.target[1];
  viewer.cameraMoved();
  return true;
}

const eventKey = (e) => `event:${e.id ?? ""}:${e.kind}:${e.frame}:${e.team ?? e.allyTeam}`;

export async function goToEvent(ctx, e) {
  if (e.place) return goToMoment(ctx, { key: eventKey(e), frame: e.frame, place: e.place });
  const target = Math.max(
    ctx.transport.first,
    e.frame - EVENT_LEAD_SECONDS * ctx.transport.perSecond,
  );
  const { undo, done } = seekByToggle(ctx, eventKey(e), target);
  await done;
  if (!undo && e.unitId !== undefined) {
    ctx.followCamera(null);
    cameraToUnit(ctx, e.unitId);
  }
}

export function metricChoices(ctx, choice) {
  return availableMetrics(ctx.stats).map((m) => {
    const b = choice(
      m.label,
      `The graph shows ${m.label.toLowerCase()} (again: the one before)`,
      () => {
        const pick = ctx.graphToggle.choose(m.id, ctx.bar.metric);
        ctx.bar.setMetric(pick.undo ? pick.before : m.id);
      },
    );
    b.dataset.metric = m.id;
    b.dataset.tracked = "graph";
    return b;
  });
}

export function markMetricChoices(buttons, metric) {
  for (const b of buttons) b.classList.toggle("on", b.dataset.metric === metric);
}
