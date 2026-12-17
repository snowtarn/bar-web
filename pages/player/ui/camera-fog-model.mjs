// Whose fog of war and whose camera, as one state {fog, follow}, and how each control changes it.
// fog is NO_FOG or an ally team, as BAR's line of sight is an ally team's. When both are set they
// are of the same ally team: following moves the fog to the player's team, and choosing another
// team's fog stops following.

import { Toggle } from "./toggle.mjs";

export const NO_FOG = -1;
export const START = Object.freeze({ fog: NO_FOG, follow: null });

export function followPlayer(state, player, allyTeamOf) {
  const allyTeam = allyTeamOf(player);
  const fog = state.fog !== NO_FOG && allyTeam !== undefined ? allyTeam : state.fog;
  return { fog, follow: player };
}

export function freeCamera(state) {
  return { fog: state.fog, follow: null };
}

export function showFog(state, allyTeam, allyTeamOf) {
  const keeps =
    state.follow !== null && (allyTeam === NO_FOG || allyTeamOf(state.follow) === allyTeam);
  return { fog: allyTeam, follow: keeps ? state.follow : null };
}

// Off when a team's fog is on; else the followed player's team's, or else `fallback`'s.
export function switchFog(state, allyTeamOf, fallback) {
  if (state.fog !== NO_FOG) return showFog(state, NO_FOG, allyTeamOf);
  const followed = state.follow === null ? undefined : allyTeamOf(state.follow);
  const allyTeam = followed ?? fallback;
  return allyTeam === undefined ? state : showFog(state, allyTeam, allyTeamOf);
}

export function sameState(a, b) {
  return a.fog === b.fog && a.follow === b.follow;
}

// A control's choice applies; the same control again returns to the state from before its first
// time (toggle.mjs); any other change forgets that.
export class CameraFog {
  constructor() {
    this.state = START;
    this.toggle = new Toggle();
  }

  // A control whose choice is already the state, made some other way, turns it `off`.
  choose(key, next, off = next) {
    const already = sameState(next, this.state) && !this.toggle.isActive(key);
    const pick = this.toggle.choose(key, this.state);
    if (pick.undo) this.state = pick.before;
    else this.state = already ? off : next;
    return { state: this.state, undo: pick.undo };
  }

  set(next) {
    this.toggle.forget();
    this.state = next;
    return this.state;
  }
}

export function followablePlayers(cameras) {
  return (cameras?.players ?? []).filter((p) => (cameras.samples[p.player]?.length ?? 0) > 0);
}

// Taps and boxes select (gestures.mjs).
const SELECTING = new Set(["tap", "box", "boxend", "boxcancel"]);

export function gestureMovesCamera(type) {
  return !SELECTING.has(type);
}

// cameraKeys: move -> keys (renderer camera-input.ts CAMERA_KEYS).
export function keyMovesCamera(key, cameraKeys = {}) {
  return Object.values(cameraKeys).some((keys) => keys.includes(key.toLowerCase()));
}

// The left button selects.
export function buttonMovesCamera(button) {
  return button === 1 || button === 2;
}
