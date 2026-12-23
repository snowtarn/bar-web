// Quick match on the Open games page: the session (quick-session.mjs) wired to the site's rooms,
// the card and the game's frame.

import { pageAddress, pagesOf } from "../../shared/page-addresses.mjs";
import { pageStorage } from "../../shared/storage.mjs";
import { engineDevice } from "../../ui/engine-support.mjs";
import { startReleaseNotice } from "../../ui/release-notice.mjs";
import { track } from "../../usage/track.mjs";
import { startRefusal } from "./fresh-build.mjs";
import { createGameFrame } from "./game-frame.mjs";
import { friendLobby, hostLobby, newRoomId, roomLink } from "./link-lobby.mjs";
import { nameOf, openGame, socketOpener } from "./link-page.mjs";
import { ROOM_AIS, randomName } from "./link-room.mjs";
import { checkName } from "./name-check.mjs";
import { fetchList } from "./public-rooms.mjs";
import { mountQuickCard } from "./quick-card.mjs";
import { drawnMap, offersQuick, QUICK } from "./quick-match.mjs";
import { QuickMatch } from "./quick-session.mjs";
import { siteRoomWarmer } from "./room-warmer.mjs";
import { createTabSign, signOpponent } from "./tab-sign.mjs";
import { onlinePages } from "./viewer-link.mjs";

// What both sides of a room take, for the room `id`.
function sideOf({ id, ...callbacks }, { here, roomPage }) {
  return {
    ...callbacks,
    id,
    open: socketOpener(here, id),
    link: roomLink(here, id, roomPage),
    name: nameOf(pageStorage()),
    otherName: () => randomName(),
    checkName: (name) => checkName(name, here),
  };
}

// `offer(shapes)`: the shapes the site's list takes. The card shows from the first answer with ours.
export function mountQuickMatch(section, { site, here, roomPage }) {
  const kind = engineDevice().coarse ? "phone" : "computer";
  const checkStart = () => startRefusal({ own: site.release });
  const { content } = pagesOf(new URLSearchParams(), here, site);
  const place = { here, roomPage };
  let warming = null;
  let draw = () => {};
  const sign = signOpponent(createTabSign());
  const frame = createGameFrame(() => match.back(), {
    release: site.release,
    backLabel: "Back to Open games",
  });
  const match = new QuickMatch({
    kind,
    newId: newRoomId,
    listRooms: async () => (await fetchList(here, { mode: QUICK })).rooms,
    host: (side) =>
      hostLobby({
        ...sideOf(side, place),
        ais: ROOM_AIS,
        quick: kind,
        map: drawnMap(),
        checkStart,
      }),
    join: (side) => friendLobby(sideOf(side, place)),
    openGame: (started, { id, lobby }) =>
      openGame(started, { id, here, pages: onlinePages(here, site), content, frame, lobby }),
    closeGame: frame.close,
    checkStart,
    tell: (fields) => track("quick_match", fields),
    onChange: () => {
      const view = match.view();
      if (view.phase === "playing" || view.phase === "idle") warming?.stop();
      else if (match.map) warming?.map(match.map);
      draw(view);
      sign(view);
    },
  });
  const press = () => {
    warming = siteRoomWarmer(site, { here });
    match.press();
  };
  const offer = (shapes) => {
    if (!section.hidden || !offersQuick(shapes)) return;
    draw = mountQuickCard(section, {
      play: pageAddress(site, "skirmish", here),
      onPress: press,
      onCancel: () => match.cancel(),
      onSkirmish: () => match.cancel("skirmish"),
    });
    draw(match.view());
    section.hidden = false;
  };
  // captured, so that the usage reporter's own pagehide sends it too
  globalThis.addEventListener("pagehide", () => match.cancel(), { capture: true });
  startReleaseNotice({ quiet: () => match.busy });
  return { offer, roomId: () => match.roomId };
}
