// The Events panel, a part of the interface (parts/host.mjs): its button on the bar, what its rows
// do, and its marks on the timeline. Loaded only for a replay that has events
// (watch/replay-events.mjs).

import { oncePerTurn } from "../../../ui/once-per-turn.mjs";
import { track } from "../../../usage/track.mjs";
import { checkedEvents } from "../../data/replay-events.mjs";
import { Game } from "./game.mjs";
import { eventMarks, timelineOf } from "./marks.mjs";
import { eventLists } from "./model.mjs";
import { mountEventsView } from "./view.mjs";

const BUTTON = { id: "events", label: "Events", icon: "flag", spot: "bar" };
const TOPICS = ["time", "players", "view"];
const KEY = "events:"; // of the rows' moments

function goTo(player, game, { key, frame, place }) {
  track("events", { action: "row" });
  player.send("moment", { id: KEY + key, seconds: game.secondsOf(frame), ...place });
}

function eventsSource(player, game, events) {
  return {
    lists: eventLists(events),
    names: game.names,
    stats: events.stats,
    credit: events.credit,
    teams: () => game.teams(),
    namesFor: () => game.players,
    frame: () => game.frame,
    spoilers: () => game.spoilers,
    chosen: (key) => game.moment === KEY + key,
    anyChosen: () => game.moment?.startsWith(KEY) ?? false,
    onItem: (item) => goTo(player, game, item),
  };
}

class EventsPanel {
  constructor(player, events) {
    const game = new Game();
    const source = eventsSource(player, game, events);
    this.player = player;
    this.place = player.place("column", { label: "Events", onClose: () => this.set(false) });
    source.onClose = () => this.set(false);
    this.view = mountEventsView(this.place.element, source);
    const update = oncePerTurn(() => this.view.update());
    for (const topic of TOPICS)
      player.on({
        [topic]: (fields) => {
          game.hear(topic, fields);
          update();
        },
      });
    player.on({ buttonClick: () => this.press() });
    player.send("state", { topics: ["time"] }); // where the recording starts, for the marks
    player.send(
      "timeline",
      timelineOf(eventMarks(source.lists), (f) => game.secondsOf(f)),
    );
    this.set(false);
  }

  press() {
    this.set(!this.on);
    track("panel", { item: "events", open: this.on });
  }

  // While it is closed it asks for nothing.
  set(on) {
    this.on = on;
    this.player.send("state", { topics: on ? TOPICS : [] });
    this.player.send("buttons", { buttons: [{ ...BUTTON, on }] });
    this.place.show(on);
    if (on) this.view.restart();
  }
}

/** Adds the panel for `file` (an events file as read) to the player; nothing for a wrong one. */
export function mountEvents(player, file) {
  const events = checkedEvents(file);
  if (events) new EventsPanel(player, events);
}
