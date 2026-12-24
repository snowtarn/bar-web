// The list's cards (docs/interface-guide.md). Picture and title are plain links, so keyboard,
// middle click and "open in new tab" work. A replay without a recording gets an engine card,
// disabled with a short reason where it cannot run.

import { withStart } from "../shared/curated-starts.mjs";
import { engineHref, fromIndex, watchHref } from "../shared/page-addresses.mjs";
import { sizeLabel } from "../shared/watch-order.mjs";
import { element } from "../ui/dom.mjs";
import { icon } from "../ui/icons.mjs";
import { shareLink } from "../ui/share.mjs";
import { ago, duration, sidesOf } from "./addresses.mjs";
import { readFilters, searchHref, tagHref, tagLabel, tagList, toggleTag } from "./filter.mjs";
import { openedAs } from "./opened.mjs";
import { viewsLabel } from "./views.mjs";

function thumb(entry, pages) {
  if (entry.thumb)
    return element("img", {
      className: "thumb",
      dataset: { src: fromIndex(entry.thumb, pages) }, // thumbs.mjs gives the address, first row first
      alt: "",
      loading: "lazy",
      fetchpriority: "low", // thumbs.mjs raises the first row's
      decoding: "async",
    });
  return element("div", { className: "thumb none", "aria-hidden": "true" }, [
    element("span", { className: "map-name" }, [entry.map]),
    element("span", { className: "map-note" }, ["No map picture yet"]),
  ]);
}

const LEVELS = 9; // the highest of an entry's `activity`

// The damage in each 24th of the game, as levels on a log scale (tools/replay/src/index/rank.ts).
function damageStrip({ activity = [] }) {
  if (activity.length === 0) return [];
  const bars = activity.map((level) =>
    element("i", { style: `height: ${Math.max(1, (level / LEVELS) * 100)}%` }),
  );
  return [
    element("div", { className: "damage" }, [
      element("div", { className: "bars", "aria-hidden": "true" }, bars),
      element("span", {}, ["Damage over time"]),
    ]),
  ];
}

function playerLink(name, here) {
  const title = `Replays with ${name}`;
  const dataset = { event: "link", eventItem: "player" };
  return element("a", { className: "player", href: searchHref(name, here), title, dataset }, [
    name,
  ]);
}

function nameList(names, here) {
  return names.flatMap((name, n) =>
    n > 0 ? [", ", playerLink(name, here)] : [playerLink(name, here)],
  );
}

// "+N" opens all the side's names on hover, focus or tap, out of flow so the card does not move.
function morePlayers(side, here) {
  // a link per name, so each is a target of usable size
  const links = side.all.map((name) => playerLink(name, here));
  const names = element("span", { className: "names", role: "group" }, links);
  const label = `${side.all.length} players: show all player names`;
  const toggle = element(
    "button",
    {
      type: "button",
      className: "more-names",
      "aria-label": label,
      dataset: { event: "players_more" },
    },
    [`+${side.more}`],
  );
  const box = element("span", { className: "more" }, [toggle, names]);
  toggle.addEventListener("click", () => box.classList.toggle("open"));
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    box.classList.remove("open");
    document.activeElement?.blur();
  });
  closeOnOutsideTap();
  return box;
}

let listening = false;

// One listener for all the cards.
function closeOnOutsideTap() {
  if (listening) return;
  listening = true;
  document.addEventListener("pointerdown", (event) => {
    for (const box of document.querySelectorAll(".more.open"))
      if (!box.contains(event.target)) box.classList.remove("open");
  });
}

function players(teams, here) {
  const parts = [];
  for (const [i, side] of sidesOf(teams).entries()) {
    if (i > 0) parts.push(" vs ");
    parts.push(...nameList(side.names, here));
    if (side.more > 0) parts.push("\u00a0", morePlayers(side, here));
  }
  return element("div", { className: "players" }, parts);
}

// Each tag's address toggles it in the filter.
export function tagLinks(tags = [], here) {
  const { tag: chosen } = readFilters(new URL(here).searchParams);
  const active = tagList(chosen);
  return tags.map((tag) => ({
    tag,
    href: tagHref(toggleTag(chosen, tag), here),
    active: active.includes(tag),
  }));
}

function tagChips(tags, here) {
  const chips = tagLinks(tags, here).map(({ tag, href, active }) =>
    element(
      "a",
      {
        className: active ? "tag active" : "tag",
        href,
        title: active ? `Stop filtering by ${tagLabel(tag)}` : `Replays tagged ${tagLabel(tag)}`,
        dataset: { event: "link", eventItem: "tag" },
      },
      [tagLabel(tag)],
    ),
  );
  return element("div", { className: "tags" }, chips);
}

export function factParts(entry, views) {
  const watched = views?.get(entry.id);
  return watched ? [{ className: "views", text: viewsLabel(watched) }] : [];
}

// Empty until the view counts are in (views.mjs addViewCounts).
function facts(entry, views) {
  const parts = factParts(entry, views).map(({ className, text }) =>
    element("span", { className }, [text]),
  );
  return element("div", { className: "facts" }, parts);
}

function heading(title, entry, nowMs) {
  return element("div", { className: "heading" }, [
    title,
    element("span", { className: "when" }, [ago(entry.date, nowMs)]),
  ]);
}

const SHARE_SAYS = { copied: "Link copied", failed: "Copy failed" };
const SHARE_LABEL = "Share this replay";

// A child of the card, not of the picture's link, so it is not nested inside a link.
function shareButton(href, title) {
  const says = element("span", { className: "says", role: "status" });
  const button = element(
    "button",
    {
      type: "button",
      className: "share",
      title: SHARE_LABEL,
      "aria-label": SHARE_LABEL,
      dataset: { event: "share", eventVia: "card" },
    },
    [icon("share", 18)],
  );
  button.addEventListener("click", async () => {
    const text = SHARE_SAYS[await shareLink({ url: href, title })];
    if (!text) return;
    says.textContent = text;
    setTimeout(() => {
      says.textContent = "";
    }, 2000);
  });
  return element("span", { className: "share-wrap" }, [button, says]);
}

// `missing` is from ui/engine-support.mjs. `versions` null skips the version check.
export function engineOffer(entry, missing, versions = null) {
  if (!entry.playable) return { note: "Game files not mirrored yet" };
  if (versions && !versions.includes(entry.engine))
    return { note: `Engine ${entry.engine} is not on this site yet` };
  if (missing) return { run: true, note: missing };
  return { run: true, note: "Runs with the engine in this browser" };
}

function engineCard(entry, pages, nowMs, missing, here, versions) {
  const offer = engineOffer(entry, missing, versions);
  const href = offer.run ? engineHref(entry.id, pages, { engine: entry.engine }) : null;
  const picture = [
    thumb(entry, pages),
    element("span", { className: "badge engine" }, ["Engine"]),
    element("span", { className: "badge size" }, [sizeLabel(entry.teams) || "?"]),
    element("span", { className: "badge length" }, [duration(entry.durationS)]),
  ];
  const play = href
    ? element(
        "a",
        {
          className: "play",
          href,
          "aria-label": `Run ${entry.map}`,
          dataset: openedAs(entry.id, "play"),
        },
        picture,
      )
    : element("div", { className: "play" }, picture);
  const title = href
    ? element("a", { className: "title", href, dataset: openedAs(entry.id, "card") }, [entry.map])
    : element("span", { className: "title" }, [entry.map]);
  const className = offer.run ? "card engine" : "card engine disabled";
  return element("article", { className, dataset: { id: entry.id } }, [
    play,
    ...(href ? [shareButton(href, `${entry.map}: a BAR replay`)] : []),
    element("div", { className: "meta" }, [
      heading(title, entry, nowMs),
      players(entry.teams, here),
      tagChips(entry.tags, here),
      element("div", { className: "row" }, [element("span", { className: "offer" }, [offer.note])]),
    ]),
  ]);
}

// `here`: the landing page's address, which the players' links search from. `via`: where a
// recorded replay is opened from (opened.mjs), when that is not the list.
export function card(
  entry,
  pages,
  nowMs,
  { missing = null, here, views = null, versions = null, via = null },
) {
  if (!entry.enhanced) return engineCard(entry, pages, nowMs, missing, here, versions);
  const href = withStart(watchHref(entry.id, pages), entry.id);
  const size = sizeLabel(entry.teams);
  const play = element(
    "a",
    {
      className: "play",
      href,
      "aria-label": `Watch ${entry.map}`,
      dataset: openedAs(entry.id, via ?? "play"),
    },
    [
      thumb(entry, pages),
      element("span", { className: "badge size" }, [size || "?"]),
      element("span", { className: "badge length" }, [duration(entry.durationS)]),
    ],
  );
  const title = element(
    "a",
    { className: "title", href, dataset: openedAs(entry.id, via ?? "card") },
    [entry.map],
  );
  return element("article", { className: "card", dataset: { id: entry.id } }, [
    play,
    shareButton(href, `${entry.map}: a BAR replay`),
    element("div", { className: "meta" }, [
      heading(title, entry, nowMs),
      players(entry.teams, here),
      tagChips(entry.tags, here),
      facts(entry, views),
      ...damageStrip(entry),
    ]),
  ]);
}
