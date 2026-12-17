// The card over the game once it has played to its last frame: Watch again, All replays, Play this map.
// A seek back takes it away.

import { pageAddress } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { element } from "../../ui/dom.mjs";
import { MAPS } from "../skirmish/maps.mjs";
import { homeAddress } from "../ui/home-link.mjs";

const END_MS = 500; // how often the end is looked for

export function playThisMap(play, mapFile) {
  const file = String(mapFile ?? "").toLowerCase();
  const map = MAPS.find((m) => m.fileName.toLowerCase() === file);
  if (!play || !map) return null;
  const url = new URL(play);
  url.searchParams.set("map", map.key);
  return url.href;
}

export const atEnd = (transport) => transport.frame() >= transport.last;

export function pauseAtEnd(transport) {
  if (!transport.paused()) transport.setPlayback(transport.speed(), true);
}

export function endWays({ again, home, play }) {
  return [
    { label: "Watch again", run: again },
    ...(home ? [{ label: "All replays", href: home }] : []),
    ...(play ? [{ label: "Play this map", href: play }] : []),
  ];
}

function wayElement(way, primary) {
  const className = primary ? "button primary" : "button";
  if (way.href) return element("a", { className, href: way.href, textContent: way.label });
  const button = element("button", { type: "button", className, textContent: way.label });
  button.addEventListener("click", way.run);
  return button;
}

function endCard(ways, close) {
  const shut = element("button", {
    type: "button",
    className: "button quiet",
    textContent: "Close",
  });
  shut.addEventListener("click", close);
  const card = element("section", { className: "problem-card over replay-end" }, [
    element("h2", { textContent: "The replay has ended" }),
    element("div", { className: "actions" }, [...ways.map((w, i) => wayElement(w, i === 0)), shut]),
  ]);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "The replay has ended");
  return card;
}

export function watchReplayEnd(root, transport, { home, play, mapFile }, every = setInterval) {
  let card = null;
  let closed = false;
  const close = () => {
    card?.remove();
    card = null;
  };
  const again = () => {
    close();
    transport.seek(transport.first);
    transport.setPlayback(transport.speed(), false);
  };
  const ways = endWays({ again, home, play: playThisMap(play, mapFile) });
  every(() => {
    if (!atEnd(transport)) {
      closed = false;
      return close();
    }
    if (card || closed) return;
    pauseAtEnd(transport);
    card = endCard(ways, () => {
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
