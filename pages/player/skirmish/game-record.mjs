// A skirmish's address carries the id it is kept by on this device (history/game-store.mjs), so
// revisiting it shows the game.

import { START_PARAM } from "./choices.mjs";

export const GAME_PARAM = "game";
const ID_LENGTH = 12;

export function newGameId(random = Math.random) {
  let id = "";
  while (id.length < ID_LENGTH) id += Math.floor(random() * 36).toString(36);
  return id;
}

export function gameAddress(href, id) {
  const url = new URL(href);
  url.searchParams.set(GAME_PARAM, id);
  return url.href;
}

// A new game's address. With `start` it skips the setup card and plays the remembered choices.
export function againAddress(href, { start = false } = {}) {
  const url = new URL(href);
  url.searchParams.delete(GAME_PARAM);
  url.searchParams.delete(START_PARAM);
  if (start) url.searchParams.set(START_PARAM, "1");
  return url.href;
}
