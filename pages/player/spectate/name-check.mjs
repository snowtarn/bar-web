// Checks a room-by-link name: its shape here, then the site's word list. Ref: bar-infra names.mjs
// A site that cannot be asked takes the name: the room asks the Worker again when a friend joins.

import { nameProblem } from "./link-room.mjs";

export const NAME_PATH = "/rooms/name";

export async function checkName(name, here, fetcher = fetch) {
  const shape = nameProblem(name);
  if (shape) return shape;
  const url = new URL(NAME_PATH, here);
  url.searchParams.set("name", name);
  try {
    const answer = await fetcher(url, { cache: "no-store" });
    if (!answer.ok) return null;
    const { ok, problem } = await answer.json();
    return ok === false && typeof problem === "string" ? problem : null;
  } catch {
    return null;
  }
}
