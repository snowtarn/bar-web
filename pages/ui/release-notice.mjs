// The notice that a newer release of the site is out (release-watch.mjs), with Reload and a
// close button. On a page with a game (`consequence`) it says what a reload costs, and it waits
// while quiet() (a game runs in the page's frame).

import { readSite } from "../shared/site-config.mjs";
import { element, tagEvent } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { watchRelease } from "./release-watch.mjs";

const NOTICE_TEXT = "A new version of this site is out.";
// What a reload costs on a page with a game.
export const RESTARTS_REPLAY = "Reloading starts this replay again.";

function releaseNotice({ consequence = "" }) {
  const text = consequence ? `${NOTICE_TEXT} ${consequence}` : NOTICE_TEXT;
  return element("div", { id: "release-notice", className: "ui", role: "status" }, [
    element("span", { className: "text", textContent: text }),
    tagEvent(
      element("button", { type: "button", className: "reload", textContent: "Reload" }),
      "button",
      { item: "release-reload" },
    ),
    tagEvent(
      element("button", { type: "button", className: "close", title: "Dismiss" }, [
        icon("close", 12),
      ]),
      "button",
      { item: "release-dismiss" },
    ),
  ]);
}

function showReleaseNotice(root, { consequence, location = globalThis.location } = {}) {
  const notice = releaseNotice({ consequence });
  notice.querySelector(".reload").addEventListener("click", () => location.reload());
  notice.querySelector(".close").addEventListener("click", () => notice.remove());
  root.append(notice);
  return notice;
}

const QUIET_CHECK_MS = 5000;

export function whenQuiet(quiet, show, { every = setInterval, stopEvery = clearInterval } = {}) {
  if (!quiet()) return show();
  const timer = every(() => {
    if (quiet()) return;
    stopEvery(timer);
    show();
  }, QUIET_CHECK_MS);
}

export async function startReleaseNotice({
  consequence,
  quiet = () => false,
  root = globalThis.document?.body,
} = {}) {
  const site = await readSite(globalThis.location.href);
  return watchRelease({
    own: site.release,
    onNewer: () => whenQuiet(quiet, () => showReleaseNotice(root, { consequence })),
  });
}
