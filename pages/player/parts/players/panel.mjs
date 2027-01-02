// The list of players, a part of the interface (parts/host.mjs), in the top right corner: everybody
// by side with their stores and income, whose fog is on and whose camera is followed.

import { toldTopics } from "../../../ui/told-topics.mjs";
import { listOf } from "./model.mjs";
import { mountListView } from "./view.mjs";

const TOPICS = ["view", "players", "economy"];

/** Adds the list to the player, off until show(true): {handle, show(on)}. `handle` collapses it. */
export function mountPlayerList(player) {
  const place = player.place("corner", { title: "Players", icon: "players" });
  const view = mountListView(place, (type, fields) => player.send(type, fields));
  const tell = toldTopics(player, TOPICS, (told) => view.update(listOf(told)));
  return {
    handle: place.handle,
    show(on) {
      tell(on);
      place.show(on);
    },
  };
}
