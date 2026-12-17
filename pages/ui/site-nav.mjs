// The site's header outside a game: its name, one tab per place and a slot for the page's
// buttons. A page draws it before its first picture (site-nav-early.mjs) and mountSiteNav then
// takes that header, so it never pushes the page down.

import { pageAddress } from "../shared/page-addresses.mjs";
import { element, tagEvent } from "./dom.mjs";

const TABS = [
  { name: "home", label: "Replays" },
  { name: "skirmish", label: "Play" },
  { name: "games", label: "Open games" },
  { name: "online", label: "Lobby" },
];

// The places a site may be built without (pages/site/site-layout.ts OPTIONAL_PAGES).
const OPTIONAL = new Set(["games", "online"]);

// A built site names its optional pages, a development server serves them all.
function offered(site, name) {
  if (!OPTIONAL.has(name) || !site?.pages) return true;
  return typeof site.pages[name] === "string";
}

export function navTabs(site, here, current) {
  return TABS.filter(({ name }) => offered(site, name)).map(({ name, label }) => ({
    name,
    label,
    href: pageAddress(site, name, here),
    current: name === current,
  }));
}

function tabLink({ name, label, href, current }) {
  const link = element("a", { href, textContent: label, className: "site-tab" });
  if (current) link.setAttribute("aria-current", "page");
  return tagEvent(link, "link", { item: `nav-${name}` });
}

const handleOf = (header) => ({
  element: header,
  slot: header.querySelector(".site-nav-slot"),
  remove: () => header.remove(),
});

// `remove()` is for the skirmish's setup card, which leaves for the game.
export function mountSiteNav(parent, { site, here = location.href, current }) {
  const drawn = parent.querySelector(":scope > .site-nav");
  if (drawn) return handleOf(drawn);
  const home = navTabs(site, here, null).find((tab) => tab.name === "home");
  const logo = element("a", { className: "site-logo", href: home.href }, [
    element("b", { className: "site-mark", textContent: "BAR" }),
    element("span", { textContent: " web" }),
  ]);
  logo.setAttribute("aria-label", "BAR web, replays");
  const tabs = element(
    "nav",
    { className: "site-tabs" },
    navTabs(site, here, current).map(tabLink),
  );
  tabs.setAttribute("aria-label", "Site");
  const slot = element("div", { className: "site-nav-slot" });
  const header = element("header", { className: "site-nav" }, [logo, tabs, slot]);
  parent.prepend(header);
  return handleOf(header);
}
