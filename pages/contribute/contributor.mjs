// What this browser keeps: the token it got when it joined, and how many games it has finished.

import { remember, stored } from "../shared/settings-store.mjs";

const TOKEN = "contribute-token";
const FINISHED = "contribute-finished";

export const tokenOf = (storage) => stored(TOKEN, storage);
export const keepToken = (token, storage) => remember(TOKEN, token, storage);
export const forgetToken = (storage) => remember(TOKEN, null, storage);

export const finishedGames = (storage) => Number(stored(FINISHED, storage)) || 0;
export const countFinished = (storage) => remember(FINISHED, finishedGames(storage) + 1, storage);
