// The Events panel: tabs of rows that follow playback until the viewer scrolls, a player's filter,
// and a table of the players' numbers. A row asks the page to go to its moment and place.
// source: {lists (model.mjs), stats, credit, teams() ([{team, name, side}] by side), names, namesFor(),
//          frame(), spoilers(), chosen(key), anyChosen(), onItem(item), onClose()}

import { clock } from "../../../ui/clock.mjs";
import { element, tagEvent, tagTracked } from "../../../ui/dom.mjs";
import { icon } from "../../../ui/icons.mjs";
import { amount } from "../../viewer/hud-model.mjs";
import { drawnPart, itemsFor, latestAt, numbersAt, TABS, toldAt } from "./model.mjs";
import { itemText } from "./texts.mjs";

const NUMBERS = [
  ["metal", "Metal"],
  ["damage", "Damage"],
  ["killed", "Killed"],
  ["lost", "Lost"],
];

const button = (props, children = []) => element("button", { type: "button", ...props }, children);
const action = (e, name) => tagEvent(e, "events", { action: name });

function tabButton([name, label]) {
  const tab = button({ role: "tab", id: `events-tab-${name}`, dataset: { tab: name } }, [label]);
  tab.setAttribute("aria-controls", "events-body");
  return tagEvent(tab, "events", { action: "tab", tab: name });
}

function buildHead(source) {
  const player = action(
    element("select", { title: "Only this player's events" }, [
      element("option", { value: "", textContent: "all players" }),
    ]),
    "player",
  );
  const close = tagEvent(
    button({ className: "handle", title: "Close events" }, [icon("close", 14)]),
    "panel",
    { item: "events", open: false },
  );
  close.addEventListener("click", source.onClose);
  const title = element("span", { className: "title", textContent: "Events" });
  return { head: element("div", { className: "head" }, [title, player, close]), player };
}

function creditLink({ name, url }) {
  const link = element("a", {
    className: "credit",
    href: url,
    target: "_blank",
    rel: "noopener",
    textContent: `Data from ${name}`,
  });
  return tagEvent(link, "link", { item: "events_credit" });
}

function buildBody() {
  const earlier = action(button({ className: "more", textContent: "Show earlier" }), "more");
  const later = action(button({ className: "more", textContent: "Show more" }), "more");
  const rows = element("ol", { className: "rows" });
  const empty = element("div", { className: "empty", textContent: "Nothing yet" });
  const numbers = element("table", { className: "numbers" });
  const body = element("div", { id: "events-body", className: "body", role: "tabpanel" }, [
    ...[earlier, rows, empty, later, numbers],
  ]);
  return { body, earlier, later, rows, empty, numbers };
}

function buildView(root, source) {
  const { head, player } = buildHead(source);
  const tabs = element("div", { className: "tabs", role: "tablist" }, TABS.map(tabButton));
  const parts = buildBody();
  const now = action(
    button({ className: "jump-now", hidden: true }, ["Now ", icon("down", 12)]),
    "now",
  );
  const future = action(button({ className: "future" }), "future");
  const foot = element("div", { className: "foot" }, [
    future,
    ...(source.credit ? [creditLink(source.credit)] : []),
  ]);
  const view = element(
    "div",
    { id: "events", className: "ui view", role: "region", ariaLabel: "Events", hidden: true },
    [head, tabs, parts.body, now, foot],
  );
  root.append(view);
  return { view, player, tabs, now, future, foot, ...parts };
}

// The page's keys and the camera's stay out of it.
function keepInputInside(view) {
  view.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  view.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") e.stopPropagation();
  });
}

const who = (team, names) =>
  element("span", {
    className: "who",
    textContent: names.teamName(team),
    style: `--team: ${names.teamColour(team)}`,
  });

function itemRow(item, names) {
  const text = itemText(item, names);
  const words = element("span", { className: "words" }, [
    ...(text.who === null ? [] : [who(text.who, names), " "]),
    element("span", { className: "what", textContent: text.what }),
    ...(text.detail
      ? [" ", element("span", { className: "detail", textContent: text.detail })]
      : []),
  ]);
  const metal = element("span", { className: "metal" }, [
    text.metal,
    ...(text.metal ? [element("span", { className: "unit", textContent: " metal" })] : []),
  ]);
  const row = tagTracked(
    button({ dataset: { key: item.key } }, [
      element("time", { textContent: clock(item.frame) }),
      words,
      metal,
    ]),
    "seek",
  );
  return element("li", {}, [row]);
}

// Puts `nodes` into `parent`, touching only what differs: a row with the focus keeps it.
function syncChildren(parent, nodes) {
  const wanted = new Set(nodes);
  for (const child of [...parent.children]) if (!wanted.has(child)) child.remove();
  for (const [i, node] of nodes.entries())
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
}

function numbersTable(rows, names) {
  const heads = [["", "Player"], ...NUMBERS].map(([, label]) =>
    element("th", { scope: "col", textContent: label }),
  );
  const body = rows.map((row, i) =>
    element("tr", { className: i > 0 && row.side !== rows[i - 1].side ? "side" : "" }, [
      element("th", { scope: "row" }, [who(row.team, names)]),
      ...NUMBERS.map(([id]) => element("td", { textContent: amount(row[id]) })),
    ]),
  );
  return [element("thead", {}, [element("tr", {}, heads)]), element("tbody", {}, body)];
}

const freshPages = () => ({ earlier: 0, later: 0 });

class EventsView {
  constructor(root, source) {
    this.source = source;
    this.ui = buildView(root, source);
    this.view = this.ui.view;
    this.tab = TABS[0][0];
    this.follow = true;
    this.future = false; // what comes, asked for without the spoilers' switch
    this.reached = 0; // the latest moment told before a row was pressed
    this.pages = freshPages();
    this.now = -1; // where the drawn part stays while the viewer reads elsewhere
    this.rows = new Map(); // item key -> its element
    this.wire();
  }

  wire() {
    const { ui } = this;
    keepInputInside(ui.view);
    ui.tabs.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-tab]")?.dataset.tab;
      if (tab) this.choose(tab);
    });
    ui.tabs.addEventListener("keydown", (e) => this.stepTab(e));
    ui.player.addEventListener("input", () => this.restart());
    for (const kind of ["wheel", "touchmove", "keydown"])
      ui.body.addEventListener(kind, () => this.setFollow(false), { passive: true });
    ui.now.addEventListener("click", () => this.restart());
    ui.future.addEventListener("click", () => {
      this.future = !this.future;
      this.restart();
    });
    for (const way of ["earlier", "later"]) ui[way].addEventListener("click", () => this.more(way));
    ui.rows.addEventListener("click", (e) => {
      const key = e.target.closest("[data-key]")?.dataset.key;
      if (key) this.goTo(this.items().find((item) => item.key === key));
    });
  }

  // The list stays as long as it was, so that the row can be pressed again or the next one chosen.
  goTo(item) {
    this.reached = Math.max(this.toldTo(), item.known);
    this.source.onItem(item);
  }

  // Up to when events are told without spoilers.
  toldTo() {
    if (!this.source.anyChosen()) this.reached = 0;
    return Math.max(this.source.frame(), this.reached);
  }

  get player() {
    return this.ui.player.value === "" ? null : Number(this.ui.player.value);
  }

  get showsFuture() {
    return this.future || this.source.spoilers();
  }

  items() {
    return itemsFor(this.source.lists[this.tab] ?? [], this.player);
  }

  choose(tab) {
    this.tab = tab;
    this.restart();
  }

  // Left and right between the tabs, as in any tab list.
  stepTab(e) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = TABS.findIndex(([name]) => name === this.tab);
    const [next] = TABS[(at + step + TABS.length) % TABS.length];
    this.choose(next);
    this.ui.tabs.querySelector(`[data-tab="${next}"]`).focus();
  }

  more(way) {
    this.setFollow(false);
    this.pages[way]++;
    this.update();
  }

  setFollow(on) {
    this.follow = on;
    this.ui.now.hidden = on || this.tab === "players";
  }

  // To the moment shown, following again.
  restart() {
    this.pages = freshPages();
    this.scrolledTo = undefined;
    this.setFollow(true);
    this.update();
  }

  show(on) {
    this.ui.view.hidden = !on;
    if (on) this.restart();
  }

  update() {
    if (this.ui.view.hidden) return;
    this.fillPlayers();
    this.markTab();
    const table = this.tab === "players";
    for (const part of ["rows", "empty", "earlier", "later"]) this.ui[part].hidden = table;
    this.ui.numbers.hidden = !table;
    if (table) this.updateNumbers();
    else this.updateRows();
    this.updateFoot(table);
  }

  // Names become better known once the replay's statistics are there.
  fillPlayers() {
    if (this.filledFor === this.source.namesFor()) return;
    this.filledFor = this.source.namesFor();
    this.rows.clear();
    this.numbersFor = null;
    const { player } = this.ui;
    const chosen = player.value;
    const options = this.source
      .teams()
      .map(({ team, name }) => element("option", { value: String(team), textContent: name }));
    player.replaceChildren(player.firstChild, ...options);
    player.value = chosen;
  }

  markTab() {
    for (const tab of this.ui.tabs.children) {
      const on = tab.dataset.tab === this.tab;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    this.ui.body.setAttribute("aria-labelledby", `events-tab-${this.tab}`);
  }

  updateRows() {
    const frame = this.source.frame();
    const items = toldAt(this.items(), this.toldTo(), { future: this.showsFuture });
    const now = latestAt(items, frame);
    if (this.follow) this.now = now;
    const { from, to } = drawnPart(items.length, this.now, this.pages);
    const drawn = items.slice(from, to);
    syncChildren(
      this.ui.rows,
      drawn.map((item) => this.rowOf(item)),
    );
    this.markRows(drawn, now - from, frame);
    this.ui.empty.hidden = drawn.length > 0;
    this.ui.earlier.hidden = from === 0;
    this.ui.later.hidden = to === items.length;
    if (this.follow) this.scrollToNow(now - from);
  }

  rowOf(item) {
    if (!this.rows.has(item.key)) this.rows.set(item.key, itemRow(item, this.source.names));
    return this.rows.get(item.key);
  }

  markRows(drawn, now, frame) {
    for (const [i, item] of drawn.entries()) {
      const li = this.ui.rows.children[i];
      li.classList.toggle("now", i === now);
      li.classList.toggle("future", item.known > frame);
      li.classList.toggle("chosen", this.source.chosen(item.key));
      if (i === now) li.setAttribute("aria-current", "time");
      else li.removeAttribute("aria-current");
    }
  }

  // Only when another row is the latest: scrolling reads the layout. In the middle where more
  // comes after it.
  scrollToNow(now) {
    const li = this.ui.rows.children[now] ?? null;
    if (li === this.scrolledTo) return;
    this.scrolledTo = li;
    if (li) li.scrollIntoView({ block: this.showsFuture ? "center" : "nearest" });
    else this.ui.body.scrollTop = 0;
  }

  updateNumbers() {
    const numbers = numbersAt(this.source.stats, this.source.frame());
    const rows = this.source
      .teams()
      .filter(({ team }) => this.player === null || team === this.player)
      .map(({ team, side }) => ({ side, ...numbers.find((n) => n.team === team) }))
      .filter((row) => "metal" in row);
    const key = JSON.stringify(rows);
    if (key === this.numbersFor) return;
    this.numbersFor = key;
    this.ui.numbers.replaceChildren(...numbersTable(rows, this.source.names));
  }

  updateFoot(table) {
    const { future, foot } = this.ui;
    future.hidden = table || this.source.spoilers();
    const label = this.future ? "Hide what comes" : "Show what comes";
    if (future.textContent !== label) future.textContent = label;
    foot.hidden = future.hidden && !this.source.credit;
  }
}

export const mountEventsView = (root, source) => new EventsView(root, source);
