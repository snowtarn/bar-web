// The card over the game once it has played to its last frame: who won, Watch again, Next
// replay, All replays, Play this map. A seek back takes it away.

import { pageAddress } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { clock } from "../../ui/clock.mjs";
import { element, tagEvent } from "../../ui/dom.mjs";
import { MAPS } from "../skirmish/maps.mjs";
import { homeAddress } from "../ui/home-link.mjs";
import { allyTeamName } from "../ui/team-name.mjs";

const END_MS = 500; // how often the end is looked for
const NEAR_END_S = 30; // the next replay is looked for this long before the end
const NEXT_WAIT_TICKS = 4; // how long the card waits for it, where the end came at once

export function playThisMap(play, mapFile) {
  const file = String(mapFile ?? "").toLowerCase();
  const map = MAPS.find((m) => m.fileName.toLowerCase() === file);
  if (!play || !map) return null;
  const url = new URL(play);
  url.searchParams.set("map", map.key);
  return url.href;
}

export function pauseAtEnd(transport) {
  if (!transport.paused()) transport.setPlayback(transport.speed(), true);
}

/** Whether the game ends within NEAR_END_S at the speed it plays. */
export function nearEnd(transport) {
  const left = (transport.last - transport.frame()) / transport.perSecond;
  return left <= NEAR_END_S * transport.speed();
}

/**
 * Who won, when all sides but one were eliminated (`out`): a lone player's name, else the team's.
 * Null when the replay does not tell.
 */
export function winnerOf({ players = [], out = [] }) {
  const left = players.filter((p) => !out.includes(p.allyTeam));
  const sides = new Set(left.map((p) => p.allyTeam));
  if (out.length === 0 || sides.size !== 1) return null;
  return left.length === 1 && left[0].name ? left[0].name : allyTeamName(left[0].allyTeam);
}

/** What the next replay is, in a line: "Next: Isidis crack 1.1, 1v1, 7:41". */
export function nextLine({ map, size, durationS }) {
  return `Next: ${[map, size, clock(durationS, 1)].filter(Boolean).join(", ")}`;
}

export function endWays({ again, home, play, next = null }) {
  return [
    { label: "Watch again", run: again },
    ...(next ? [{ label: "Next replay", href: next.href, opens: next.id }] : []),
    ...(home ? [{ label: "All replays", href: home }] : []),
    ...(play ? [{ label: "Play this map", href: play }] : []),
  ];
}

function wayElement(way, primary) {
  const className = primary ? "button primary" : "button";
  if (way.href) {
    const link = element("a", { className, href: way.href, textContent: way.label });
    return way.opens ? tagEvent(link, "replay_open", { replay: way.opens, via: "next" }) : link;
  }
  const button = element("button", { type: "button", className, textContent: way.label });
  button.addEventListener("click", way.run);
  return button;
}

function endCard(ways, { next, winner }, close) {
  const shut = element("button", {
    type: "button",
    className: "button quiet",
    textContent: "Close",
  });
  shut.addEventListener("click", close);
  const card = element("section", { className: "problem-card over replay-end" }, [
    element("h2", { textContent: "The replay has ended" }),
    ...(winner ? [element("p", { className: "winner", textContent: `${winner} won` })] : []),
    ...(next ? [element("p", { textContent: nextLine(next) })] : []),
    element("div", { className: "actions" }, [...ways.map((w, i) => wayElement(w, i === 0)), shut]),
  ]);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "The replay has ended");
  return card;
}

// Asks `find` once, when first wanted; `known`: it answered.
function askedOnce(find) {
  const asked = { known: false, value: null, want: () => {} };
  asked.want = () => {
    asked.want = () => {};
    const answer = (value) => Object.assign(asked, { known: true, value });
    find().then(answer, () => answer(null));
  };
  return asked;
}

/** `findNext`: gives the next replay (next-replay.mjs), or null. */
export function watchReplayEnd(
  root,
  transport,
  { home, play, mapFile, winner = null, findNext = async () => null },
  every = setInterval,
) {
  const next = askedOnce(findNext);
  let card = null;
  let closed = false;
  let waited = 0;
  const close = () => {
    card?.remove();
    card = null;
  };
  const again = () => {
    close();
    transport.seek(transport.first);
    transport.setPlayback(transport.speed(), false);
  };
  const pages = { again, home, play: playThisMap(play, mapFile) };
  every(() => {
    if (nearEnd(transport)) next.want();
    if (!transport.atEnd()) {
      closed = false;
      return close();
    }
    if (card || closed) return;
    pauseAtEnd(transport);
    if (!next.known && waited++ < NEXT_WAIT_TICKS) return;
    card = endCard(endWays({ ...pages, next: next.value }), { next: next.value, winner }, () => {
      closed = true;
      close();
    });
    root.append(card);
    card.querySelector(".button")?.focus();
  }, END_MS);
}

export async function endAddresses(here, fetchFn = fetch) {
  const site = await readSite(here, fetchFn);
  return { home: homeAddress(site, here), play: pageAddress(site, "skirmish", here) };
}
