// What the watch page shows while its replay is being converted: the map, who played and about
// how long it takes, between the site's header and footer.

import { pagesOf } from "../../shared/page-addresses.mjs";
import { estimateText, waitingNote } from "../../ui/conversion-texts.mjs";
import { DomWriter, element, tagEvent } from "../../ui/dom.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { shareLink } from "../../ui/share.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { thumbAddresses } from "../skirmish/maps.mjs";
import { HOME_LABEL, homeAddress } from "../ui/home-link.mjs";
import { headingOfReplay } from "../viewer/load-heading.mjs";
import { showMapBackdrop } from "../viewer/map-backdrop.mjs";

const TITLE_END = " | BAR replays";
const COPY = "Copy link";
const COPIED = { copied: "Copied", shared: COPY, cancelled: COPY, failed: "Not copied" };

function shareButton() {
  const button = element("button", { type: "button", className: "load-way" }, [COPY]);
  button.addEventListener("click", async () => {
    const how = await shareLink({ url: location.href, title: document.title });
    button.textContent = COPIED[how];
  });
  return tagEvent(button, "share", { via: "waiting" });
}

function homeLink(href) {
  const link = element("a", { className: "load-way", href }, [HOME_LABEL]);
  return tagEvent(link, "link", { item: "home" });
}

function waysOf(site) {
  const home = homeAddress(site, location.href);
  return element("div", { className: "load-ways" }, [
    shareButton(),
    ...(home ? [homeLink(home)] : []),
  ]);
}

function headingOf({ map, teams }) {
  const { title, subtitle, lines } = headingOfReplay({ map: map ? { name: map } : null, teams });
  return element("header", { className: "load-heading" }, [
    element("div", { className: "load-kicker" }, ["Beyond All Reason"]),
    element("h1", { className: "load-title" }, [title]),
    element("div", { className: "load-subtitle" }, [subtitle]),
    element(
      "div",
      { className: "load-lines" },
      lines.map((line) => element("div", {}, [line])),
    ),
  ]);
}

function showMap(canvas, map, site) {
  if (!map) return () => {};
  const { lists } = pagesOf(new URLSearchParams(), location.href, site);
  const folders = lists.map((list) => new URL("thumbs/", list).href);
  return showMapBackdrop(canvas, thumbAddresses(folders, { name: map }));
}

export function mountWaiting(canvas, waiting, site) {
  const pageTitle = document.title;
  const nav = mountSiteNav(document.body, { site });
  const removeMap = showMap(canvas, waiting.map, site);
  const estimate = element("p", { className: "wait-estimate", role: "status" });
  const note = element("p", { className: "wait-note" });
  const box = element("div", { className: "load-footer" }, [estimate, note, waysOf(site)]);
  const root = element("main", { className: "load-screen wait-screen" }, [headingOf(waiting), box]);
  document.body.append(root);
  const feedback = pageFeedback();
  mountSiteFoot(root, { feedback: feedback.open });
  const writer = new DomWriter(); // the status is read aloud when it is written
  return {
    show(now) {
      const text = estimateText(now, Date.now());
      writer.text(estimate, text);
      writer.text(note, waitingNote(now, Date.now()));
      document.title = `${text}${TITLE_END}`;
    },
    ready() {
      document.title = `Ready to watch${TITLE_END}`;
    },
    remove() {
      for (const part of [root, nav, feedback]) part.remove();
      removeMap();
      document.title = pageTitle;
    },
  };
}
