// The fog of war and the followed camera on the page: one state (camera-fog-model.mjs) that every
// control changes and shows. Controls follow the toggle rule and Escape undoes them; moving the
// camera on the canvas frees it; a link or a check sets it as given.

import { element, tagTracked } from "../../ui/dom.mjs";
import { track } from "../../usage/track.mjs";
import {
  buttonMovesCamera,
  CameraFog,
  followablePlayers,
  followPlayer,
  freeCamera,
  gestureMovesCamera,
  keyMovesCamera,
  NO_FOG,
  sameState,
  showFog,
  switchFog,
} from "./camera-fog-model.mjs";
import { allyTeamName } from "./team-name.mjs";

const UNDO_KEY = "camera-fog";

function allyTeamOfPlayer(ctx, player) {
  const team = ctx.cameras?.players.find((p) => p.player === player)?.team;
  return team === undefined ? undefined : allyTeamOfTeam(ctx, team);
}

function allyTeamOfTeam(ctx, team) {
  return ctx.world?.().teams.find((t) => t.id === team)?.allyTeam;
}

// When nothing says which: the expanded row's, else the first.
function teamInView(ctx) {
  const team = ctx.players?.expanded ?? null;
  const allyTeam = team === null ? undefined : allyTeamOfTeam(ctx, team);
  return allyTeam ?? ctx.world?.().teams.find((t) => t.present && !t.gaia)?.allyTeam;
}

function apply(ctx, before) {
  const { fog, follow } = ctx.cameraFog.state;
  if (fog !== before.fog) {
    ctx.wantedView = fog;
    ctx.viewer?.requestView(fog);
  }
  ctx.followed = follow;
  ctx.onCameraFog?.();
}

function choose(ctx, key, next, off) {
  const before = ctx.cameraFog.state;
  const { undo } = ctx.cameraFog.choose(key, next, off);
  if (undo) ctx.undo?.drop(UNDO_KEY);
  else ctx.undo?.push(UNDO_KEY, () => set(ctx, before));
  apply(ctx, before);
}

function set(ctx, next, undoable = false) {
  const before = ctx.cameraFog.state;
  if (sameState(before, next)) return;
  ctx.cameraFog.set(next);
  if (undoable) ctx.undo?.push(UNDO_KEY, () => set(ctx, before));
  else ctx.undo?.drop(UNDO_KEY);
  apply(ctx, before);
}

function following(ctx, player) {
  const ally = (p) => allyTeamOfPlayer(ctx, p);
  const { state } = ctx.cameraFog;
  return player === null ? freeCamera(state) : followPlayer(state, player, ally);
}

function fogOf(ctx, allyTeam) {
  return showFog(ctx.cameraFog.state, allyTeam, (p) => allyTeamOfPlayer(ctx, p));
}

// Usage events for the viewer's choices only: link and resume starts say nothing.
const tellFollow = (ctx) => track("follow", { slot: ctx.cameraFog.state.follow ?? -1 });
const tellFog = (ctx) => track("fog", { team: ctx.cameraFog.state.fog });

export function mountCameraFog(ctx) {
  ctx.cameraFog = new CameraFog();
  const view = ctx.viewer?.viewAllyTeam ?? NO_FOG;
  ctx.cameraFog.set({ fog: view, follow: null });
  ctx.wantedView = view;
  ctx.followed = null;
  ctx.allyTeamOfPlayer = (player) => allyTeamOfPlayer(ctx, player);
  ctx.chooseCamera = (player) => {
    choose(ctx, `camera:${player}`, following(ctx, player), following(ctx, null));
    tellFollow(ctx);
  };
  ctx.chooseFog = (allyTeam) => {
    choose(ctx, `fog:${allyTeam}`, fogOf(ctx, allyTeam), fogOf(ctx, NO_FOG));
    tellFog(ctx);
  };
  ctx.toggleFog = () => {
    choose(
      ctx,
      "fog-switch",
      switchFog(ctx.cameraFog.state, ctx.allyTeamOfPlayer, teamInView(ctx)),
    );
    tellFog(ctx);
  };
  ctx.pickCamera = (player) => {
    set(ctx, following(ctx, player), true);
    tellFollow(ctx);
  };
  ctx.followCamera = (player) => set(ctx, following(ctx, player));
  ctx.setView = (allyTeam) => set(ctx, fogOf(ctx, allyTeam));
}

// Selecting (a tap, a click, a box) does not free the camera.
export function wireCameraFree(ctx, canvas) {
  const free = () => {
    const wasFollowing = ctx.followed !== null;
    ctx.followCamera(null);
    if (wasFollowing) tellFollow(ctx); // said once
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && buttonMovesCamera(e.button)) free();
  });
  canvas.addEventListener("wheel", free, { passive: true });
  addEventListener("keydown", (e) => {
    if (keyMovesCamera(e.key, ctx.cameraKeys) && !e.target.closest?.("input, select, textarea"))
      free();
  });
  return (gesture) => {
    if (gestureMovesCamera(gesture.type)) free();
  };
}

export function followList(ctx) {
  const players = followablePlayers(ctx.cameras);
  const option = (value, text) => element("option", { value, textContent: text });
  const list = tagTracked(
    element("select", { title: "Follow a player's camera" }, [
      option("", players.length ? "Free camera" : "No players' cameras in this replay"),
      ...players.map((p) => option(String(p.player), playerLabel(ctx, p))),
    ]),
    "follow",
  );
  list.disabled = players.length === 0;
  list.addEventListener("change", () =>
    ctx.pickCamera(list.value === "" ? null : Number(list.value)),
  );
  ctx.followList = list;
  markFollowList(ctx);
  return list;
}

function playerLabel(ctx, p) {
  const allyTeam = allyTeamOfPlayer(ctx, p.player);
  return allyTeam === undefined ? p.name : `${p.name} (${allyTeamName(allyTeam)})`;
}

function markFollowList(ctx) {
  const value = ctx.followed === null ? "" : String(ctx.followed);
  if (ctx.followList && ctx.followList.value !== value) ctx.followList.value = value;
}

export function markCameraFogMenu(ctx) {
  markFollowList(ctx);
  const button = ctx.fogButton;
  if (!button) return;
  const fog = ctx.wantedView ?? NO_FOG;
  const text = fog === NO_FOG ? "Fog of war: off" : `Fog of war: ${allyTeamName(fog)}`;
  button.classList.toggle("on", fog !== NO_FOG);
  if (button.textContent !== text) button.textContent = text;
}

export function cameraFogLink(ctx) {
  const { fog, follow } = ctx.cameraFog.state;
  return { fog: fog === NO_FOG ? null : fog + 1, follow };
}

export function startCameraFog(ctx, link) {
  if (link.fog !== null) ctx.setView(link.fog - 1);
  if (link.follow !== null) ctx.followCamera(link.follow);
}

// The resume.mjs view-choices hook.
export function cameraFogChoices(ctx) {
  return {
    capture() {
      const { fog, follow } = ctx.cameraFog.state;
      return fog === NO_FOG && follow === null ? null : { fog, follow };
    },
    restore(view) {
      if (Number.isInteger(view.fog) && view.fog >= NO_FOG) ctx.setView(view.fog);
      if (Number.isInteger(view.follow) && view.follow >= 0) ctx.followCamera(view.follow);
    },
  };
}
