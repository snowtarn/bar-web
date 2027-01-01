// The Events panel on the page: its button beside the chat's, whose place on the screen it shares,
// what its rows do, and its marks on the bar. Loaded only for a replay that has events
// (watch/replay-events.mjs).

import { element, setFlag, tagEvent } from "../../../ui/dom.mjs";
import { icon } from "../../../ui/icons.mjs";
import { track } from "../../../usage/track.mjs";
import { checkedEvents } from "../../data/replay-events.mjs";
import { goToMoment } from "../go-to-moment.mjs";
import { barNames } from "../graph/wiring.mjs";
import { eventMarks, withMarks } from "./marks.mjs";
import { eventLists } from "./model.mjs";
import { mountEventsView } from "./view.mjs";

const KEY = "events:"; // of the rows' seeks

function eventsButton() {
  const button = element(
    "button",
    { type: "button", className: "events", title: "Events", dataset: { label: "Events" } },
    [icon("flag", 18)],
  );
  button.setAttribute("aria-label", "Events");
  return tagEvent(button, "panel", { item: "events", read: "pressed", as: "open" });
}

const playing = (ctx) =>
  ctx
    .world()
    .teams.filter((t) => t.present && !t.gaia)
    .sort((a, b) => a.allyTeam - b.allyTeam || a.id - b.id);

// A player who has left keeps the name they started with.
function namesOf(ctx) {
  const names = barNames(ctx);
  const started = (team) => ctx.stats?.teams.find((t) => t.team === team)?.name;
  return {
    ...names,
    teamName: (team) => started(team) || names.teamName(team),
    allyOf: (team) => ctx.world().teams.find((t) => t.id === team)?.allyTeam,
  };
}

function eventsSource(ctx, events, lists) {
  const names = namesOf(ctx);
  return {
    lists,
    names,
    stats: events.stats,
    credit: events.credit,
    teams: () =>
      playing(ctx).map((t) => ({ team: t.id, name: names.teamName(t.id), side: t.allyTeam })),
    namesFor: () => ctx.stats,
    frame: () => ctx.transport.frame(),
    spoilers: () => ctx.settings.spoilers,
    chosen: (key) => ctx.seekToggle.isActive(KEY + key),
    anyChosen: () => ctx.seekToggle.active?.key.startsWith(KEY) ?? false,
    onItem: ({ key, frame, place }) => {
      track("events", { action: "row" });
      return goToMoment(ctx, { key: KEY + key, frame, place });
    },
    onClose: () => ctx.events.set(false),
  };
}

/** Adds the panel for `file` (an events file as read) to the interface; nothing for a wrong one. */
export function mountEvents(root, ctx, file) {
  const events = checkedEvents(file);
  if (!events || ctx.events) return;
  const lists = eventLists(events);
  const view = mountEventsView(root, eventsSource(ctx, events, lists));
  const button = eventsButton();
  ctx.bar.ui.chat.after(button);
  ctx.bar.ui.row.classList.add("with-events");
  ctx.events = {
    update: () => view.update(),
    set(on) {
      if (on) ctx.chat.set(false);
      view.show(on);
      setFlag("events-open", on);
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    },
  };
  ctx.events.set(false);
  button.addEventListener("click", () => ctx.events.set(view.view.hidden));
  const marks = eventMarks(lists);
  ctx.barStats = (stats) => withMarks(stats, marks);
  ctx.bar.setStats(ctx.barStats(ctx.stats));
}
