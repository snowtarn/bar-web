// The playback bar's home button, to /site.json's `home`; none when the site names none. A plain
// link, so back, new tab and middle click work as usual.

import { readSite } from "../../shared/site-config.mjs";
import { element, tagEvent } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";

export const HOME_LABEL = "All replays";

// Same origin only: an address in a shared link cannot send a visitor elsewhere.
export function homeAddress(site, here) {
  if (typeof site?.home !== "string" || site.home === "") return null;
  try {
    const url = new URL(site.home, here);
    return url.origin === new URL(here).origin ? url.href : null;
  } catch {
    return null;
  }
}

function homeButton(href) {
  const link = element(
    "a",
    {
      className: "home",
      href,
      title: HOME_LABEL,
      "aria-label": HOME_LABEL,
      dataset: { label: "Replays" },
    },
    [icon("home", 18)],
  );
  return tagEvent(link, "link", { item: "home" });
}

export async function mountHomeButton(gear, { here = location.href, fetchFn = fetch } = {}) {
  const href = homeAddress(await readSite(here, fetchFn), here);
  if (!href) return null;
  const button = homeButton(href);
  gear.before(button);
  return button;
}
