// The skirmishes played on this device, kept in local storage by id. The game's address carries
// its id, so revisiting it shows the game.

import { START_PARAM } from "./choices.mjs";

export const GAMES_KEY = "bar-skirmish-games.v1";
export const GAME_PARAM = "game";
const KEEP = 20;
const ID_LENGTH = 12;

export function newGameId(random = Math.random) {
  let id = "";
  while (id.length < ID_LENGTH) id += Math.floor(random() * 36).toString(36);
  return id;
}

export function recordStart(storage, id, { choices, heading, started }) {
  const games = readGames(storage).filter((g) => g.id !== id);
  games.push({ id, choices, heading, started, result: null, frame: 0 });
  writeGames(storage, games.slice(-KEEP));
}

// With result null, records how far the game got when left.
export function recordEnd(storage, id, { result, frame }) {
  const games = readGames(storage);
  const game = games.find((g) => g.id === id);
  if (!game || game.result) return; // an end is kept: leaving afterwards does not undo it
  game.result = result;
  game.frame = frame;
  writeGames(storage, games);
}

export function gameRecord(storage, id) {
  return readGames(storage).find((g) => g.id === id) ?? null;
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

function readGames(storage) {
  try {
    const games = JSON.parse(storage?.getItem(GAMES_KEY) ?? "[]");
    return Array.isArray(games) ? games : [];
  } catch {
    return []; // unreadable: start again
  }
}

function writeGames(storage, games) {
  try {
    storage?.setItem(GAMES_KEY, JSON.stringify(games));
  } catch {
    // storage full or refused: the game is not kept
  }
}
