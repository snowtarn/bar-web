// What a part of the player's interface is told (player/parts/host.mjs), gathered from several
// topics so that it draws once for all that has changed.

import { oncePerTurn } from "./once-per-turn.mjs";

/**
 * Calls `draw({<topic>: fields})` when any of `topics` has changed, before the next picture. Gives
 * the switch `show(on)`, off at first: while it is off the player is asked for nothing.
 */
export function toldTopics(player, topics, draw) {
  const told = {};
  let shown = false;
  const drawSoon = oncePerTurn(() => {
    if (shown) draw(told);
  });
  const hear = (topic) => (fields) => {
    told[topic] = fields;
    drawSoon();
  };
  player.on(Object.fromEntries(topics.map((topic) => [topic, hear(topic)])));
  return (on) => {
    if (on === shown) return;
    shown = on;
    player.send("state", { topics: on ? topics : [] });
  };
}
