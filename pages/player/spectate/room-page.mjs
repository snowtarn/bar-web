// The room page: play with friends in a room by link, no BAR account needed. /room makes a room
// and shows its /room/<id> link at once. /room/<id> joins it, or hosts it again after a reload.

import { pageAddress, pagesOf } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { tabStorage } from "../../shared/storage.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { startReleaseNotice } from "../../ui/release-notice.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { mountThreadSetting } from "../../ui/thread-setting.mjs";
import { startUsage } from "../../usage/index.mjs";
import { rememberChoices } from "../skirmish/choices.mjs";
import { choicesOfRoom } from "../skirmish/solo-lobby.mjs";
import { startRefusal } from "./fresh-build.mjs";
import { createGameFrame } from "./game-frame.mjs";
import { NOT_OPEN, roomLink, roomsOffered, roomToOpen } from "./link-lobby.mjs";
import { runLinkRoom } from "./link-page.mjs";
import { ROOM_AIS } from "./link-room.mjs";
import { roomSetupOf } from "./room-setup.mjs";
import { siteRoomWarmer } from "./room-warmer.mjs";
import { onlinePages } from "./viewer-link.mjs";

const HOSTED_KEY = "bar-room.hosted"; // the room this tab hosts

startUsage("engine");
const site = await readSite(location.href);
const roomPage = site.pages?.room ?? null;
const byId = (id) => document.getElementById(id);

function openRoom() {
  const { id, hosting } = roomToOpen(location.href, roomPage, tabStorage().getItem(HOSTED_KEY));
  // Play's choices apply only to a room made now. The room's link drops them.
  const setup = hosting ? roomSetupOf(new URLSearchParams(location.search)) : null;
  if (hosting) tabStorage().setItem(HOSTED_KEY, id);
  if (id) history.replaceState(null, "", roomLink(location.href, id, roomPage));
  return { id, hosting, setup };
}

function ended(reason) {
  const problem = byId("problem");
  problem.textContent = reason ?? "You left the room.";
  problem.hidden = false;
  byId("room-ended").hidden = false;
  window.room = { phase: "ended" };
}

// The site's Worker has no rooms: go to the lobby page instead.
function unavailable() {
  window.room = { phase: "unavailable" };
  location.replace(onlinePages(location.href, site).online);
}

// Only me: Play reads the room's choices from this device, and the room is left with the page.
function backToPlay(state) {
  rememberChoices(choicesOfRoom(state));
  tabStorage().removeItem(HOSTED_KEY);
  location.assign(pageAddress(site, "skirmish", location.href));
}

// Shows the notice with its Reload beside the refusal.
async function checkStart(notice) {
  const refusal = await startRefusal({ own: site.release });
  if (refusal) (await notice).check();
  return refusal;
}

function openAndRun() {
  const { id, hosting, setup } = openRoom();
  if (!id) return ended(NOT_OPEN);
  let lobby = null;
  // our download percent, told to the room once we are in it
  let files = null;
  const tell = () => files !== null && lobby?.setStatus({ files }).catch(() => {});
  const onShare = (share) => {
    files = share;
    tell();
  };
  const warming = siteRoomWarmer(site, { onShare });
  const addresses = pagesOf(new URLSearchParams(), location.href, site);
  const frame = createGameFrame(() => lobby?.ended?.(), { release: site.release });
  const notice = startReleaseNotice({ quiet: frame.isOpen });
  runLinkRoom(byId("room-card"), {
    id,
    hosting,
    setup,
    here: location.href,
    roomPage,
    pages: onlinePages(location.href, site),
    content: addresses.content,
    thumbs: addresses.lists.map((list) => new URL("thumbs/", list).href),
    frame,
    ais: ROOM_AIS,
    checkStart: () => checkStart(notice),
    onDone: (reason) => {
      warming.stop();
      ended(reason);
    },
    onMap: warming.map,
    onGame: warming.stop,
    onAlone: backToPlay,
  }).then((made) => {
    lobby = made;
    tell();
  });
  window.room = { phase: "room", hosting };
}

const feedback = pageFeedback().open;
mountThreadSetting(mountSiteNav(document.body, { site, current: "skirmish" }).slot, { feedback });
mountSiteFoot(document.querySelector("main"), { feedback });
// Open at once without waiting for the rooms check, and leave if it fails.
openAndRun();
roomsOffered(location.href).then((offered) => offered || unavailable());
