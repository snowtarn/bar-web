// The name this browser plays under, kept between visits and shared by rooms by link and solo play.

import { nameProblem } from "./link-room.mjs";

export const NAME_KEY = "bar-online.link-name";

export function keptName(storage) {
  try {
    const kept = storage?.getItem(NAME_KEY)?.replaceAll(" ", "_"); // older kept names may hold spaces
    return kept && !nameProblem(kept) ? kept : null;
  } catch {
    return null;
  }
}

export function keepName(storage, name) {
  try {
    storage?.setItem(NAME_KEY, name);
  } catch {
    // storage refused: the name lasts as long as the page
  }
}
