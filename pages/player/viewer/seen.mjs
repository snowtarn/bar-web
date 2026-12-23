// What the shown team sees of a unit. The interface has every unit of the game: what a page draws,
// counts or plays from it asks here first.

import { Seen } from "../../../renderer/ts/scene/dist/index.js";

const seenAs = (viewer, id) => viewer.sight.seen(id, viewer.units.team(id));

// In sight now, or its own. Without a team's view every unit is.
export const seesUnit = (viewer, id) => seenAs(viewer, id) === Seen.Visible;

// A building seen before, drawn as a ghost, counts too.
export const knowsUnit = (viewer, id) => seesUnit(viewer, id) || seenAs(viewer, id) === Seen.Ghost;
