// Carries Play's choices into a new room by link through the room page's address.
// The room page applies them once, then its address becomes the room's link without them.

import { MAPS } from "../skirmish/maps.mjs";
import { FACTIONS } from "../skirmish/setup.mjs";
import { OPPONENTS } from "../skirmish/teams.mjs";
import { MAX_TEAMS } from "./room-model.mjs";

const PARAMS = ["map", "faction", "ai", "open"];

export function roomSetupAddress(roomPage, choices, open) {
  const url = new URL(roomPage);
  const map = MAPS.find((m) => m.key === choices.map);
  if (map) url.searchParams.set("map", map.name);
  const faction = FACTIONS.find((f) => f.toLowerCase() === choices.faction);
  if (faction) url.searchParams.set("faction", faction);
  for (const slot of choices.teams)
    if (OPPONENTS.some((o) => o.key === slot.ai))
      url.searchParams.append("ai", `${slot.ai}:${slot.team}`);
  if (open) url.searchParams.set("open", "1");
  return url.href;
}

export function openRoomAddress(roomAddress) {
  const url = new URL(roomAddress);
  url.searchParams.set("open", "1");
  return url.href;
}

// "barb-hard:1" is an opponent key and a team, team 0 being ours.
function aiOf(text) {
  const [ai, team] = text.split(":");
  const ally = Number(team);
  if (!ai || !Number.isInteger(ally) || ally < 0 || ally >= MAX_TEAMS) return null;
  return { ai, ally };
}

export function roomSetupOf(params) {
  if (!PARAMS.some((name) => params.has(name))) return null;
  return {
    map: params.get("map"),
    faction: params.get("faction"),
    ais: params.getAll("ai").map(aiOf).filter(Boolean),
    open: params.get("open") === "1",
  };
}
