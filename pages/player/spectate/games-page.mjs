// The open games page: public rooms by link, nearest first, and a way to start one.

import { pageAddress, pagesOf } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { pageFeedback } from "../../ui/page-feedback.mjs";
import { mountSiteFoot } from "../../ui/site-foot.mjs";
import { mountSiteNav } from "../../ui/site-nav.mjs";
import { mountThreadSetting } from "../../ui/thread-setting.mjs";
import { startUsage } from "../../usage/index.mjs";
import { mountQuickMatch } from "./games-quick.mjs";
import { newRoomAddress } from "./link-lobby.mjs";
import { listMaps } from "./list-maps.mjs";
import { mountPublicRooms } from "./public-rooms.mjs";
import { pictureOf } from "./room-minimap.mjs";
import { openRoomAddress } from "./room-setup.mjs";

startUsage("engine");
const site = await readSite(location.href);
const roomPage = site.pages?.room ?? null;
const roomBase = pageAddress(site, "room", location.href);

const feedback = pageFeedback().open;
mountThreadSetting(mountSiteNav(document.body, { site, current: "games" }).slot, { feedback });
mountSiteFoot(document.querySelector("main"), { feedback });
// a room started here is open to anyone, so that it is in this list
document.getElementById("start-room").href = openRoomAddress(newRoomAddress(roomBase, roomPage));
// map pictures live beside the data hosts' replay lists
const { lists } = pagesOf(new URLSearchParams(), location.href, site);
const thumbs = lists.map((list) => new URL("thumbs/", list).href);
const quick = mountQuickMatch(document.getElementById("quick-match"), {
  site,
  here: location.href,
  roomPage,
});
mountPublicRooms(document.getElementById("public-rooms"), {
  here: roomBase,
  roomPage,
  own: quick.roomId,
  onList: (list) => quick.offer(list.quick),
  mapOf: listMaps((map) => pictureOf(map, { thumbs })),
});
