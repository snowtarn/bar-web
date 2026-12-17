// The phone's players sheet, in place of BAR's tiny players list, with buttons to give allies
// metal or energy. Polled only while open.

import { element } from "../../ui/dom.mjs";
import { cssColour } from "../ui/colour.mjs";
import { GIFTS, giftLine, groupPlayers, nameOf } from "./phone-players-model.mjs";

const POLL_MS = 500;

const gift = ([resource, amount], onclick) =>
  element("button", {
    type: "button",
    className: "phone-gift",
    textContent: `+${amount} ${resource}`,
    onclick,
  });

function row(player, { give, ally }) {
  const stock =
    ally && player.metal
      ? `${Math.round(player.metal.cur)} / ${Math.round(player.energy.cur)}`
      : "";
  const top = element("div", { className: "phone-player-top" }, [
    element("span", { className: "phone-dot", style: `background:${cssColour(player.colour)}` }),
    element("span", { className: "phone-player-name", textContent: nameOf(player) }),
    element("span", { className: "phone-player-stock", textContent: stock }),
  ]);
  const gifts = ally
    ? [
        element(
          "div",
          { className: "phone-gifts" },
          GIFTS.map((g) => gift(g, () => give(player, g))),
        ),
      ]
    : [];
  return element("div", { className: `phone-player${player.dead ? " out" : ""}` }, [top, ...gifts]);
}

const heading = (text) => element("p", { className: "phone-heading", textContent: text });

export function playersView(players, give) {
  const { mine, allies, enemies } = groupPlayers(players);
  const part = (title, list, ally) =>
    list.length ? [heading(title), ...list.map((p) => row(p, { give, ally }))] : [];
  return [
    ...(mine ? [heading("You"), row(mine, { give, ally: false })] : []),
    ...part("Allies", allies, true),
    ...part("Enemies", enemies, false),
  ];
}

export function mountPlayers(root, { source }) {
  const list = element("div", { className: "phone-list phone-players" });
  const sheet = element("div", { className: "phone-sheet", hidden: true }, [list]);
  let timer = null;
  const give = (player, g) => source.request(giftLine(player, g)).catch(() => null);
  const poll = async () => {
    const text = await source.request("players").catch(() => null);
    if (text !== null) list.replaceChildren(...playersView(JSON.parse(text), give));
  };
  const close = () => {
    sheet.hidden = true;
    clearInterval(timer);
  };
  sheet.addEventListener("click", (e) => e.target === sheet && close());
  root.append(sheet);
  return {
    open() {
      sheet.hidden = false;
      poll();
      timer = setInterval(poll, POLL_MS);
    },
    stop() {
      close();
      sheet.remove();
    },
  };
}
