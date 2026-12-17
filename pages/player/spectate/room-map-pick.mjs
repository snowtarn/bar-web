// The room owner's map sheet. A map that does not take the room's teams is dimmed but may still
// be picked: Start then says what it takes.

import { element } from "../../ui/dom.mjs";
import { capacityText, mostPlayers, takesTeams } from "../skirmish/map-startboxes.mjs";
import { MAPS, thumbAddresses } from "../skirmish/maps.mjs";
import { sideSizes } from "./room-model.mjs";

export function mapChoices(room) {
  const sizes = sideSizes(room);
  return MAPS.map((m) => ({
    name: m.name,
    label: m.label,
    mb: m.mb,
    fits: sizes.length < 2 || takesTeams(m.name, sizes),
    takes: capacityText(m.name),
    most: mostPlayers(m.name),
    current: m.name === room.map,
  }));
}

export function mountMapPick(container, { thumbs = "", choose }) {
  const grid = element("div", { className: "map-sheet-grid" });
  const close = element("button", { type: "button", className: "quiet", textContent: "Close" });
  const sheet = element("dialog", { className: "map-sheet" }, [
    element("header", {}, [
      element("h2", { className: "map-sheet-title", textContent: "Pick a map" }),
      close,
    ]),
    grid,
  ]);
  sheet.setAttribute("aria-label", "Pick a map");
  close.onclick = () => sheet.close();
  const open = element("button", {
    type: "button",
    className: "quiet change-map",
    textContent: "Change map",
  });
  let shown = null;
  const openSheet = () => {
    if (!shown || container.hidden) return;
    grid.replaceChildren(...mapChoices(shown).map((c) => mapButton(c, thumbs, pick)));
    sheet.showModal();
    grid.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "center" });
  };
  open.onclick = openSheet;
  const pick = (name) => {
    sheet.close();
    if (name !== shown?.map) choose(name);
  };
  container.replaceChildren(open, sheet);
  return {
    show(room) {
      shown = room;
      container.hidden = !(room.owner && !room.running);
    },
    open: openSheet,
    get offered() {
      return !container.hidden;
    },
  };
}

function mapButton(choice, thumbs, pick) {
  const [first, ...rest] = thumbAddresses(thumbs, { name: choice.name });
  const picture = first
    ? [element("img", { src: first, alt: "", loading: "lazy", decoding: "async" })]
    : [];
  if (picture[0]) picture[0].onerror = () => nextPicture(picture[0], rest);
  const button = element(
    "button",
    {
      type: "button",
      className: `quiet map-option${choice.fits ? "" : " misfit"}`,
      title: `Takes ${choice.takes}`,
    },
    [
      ...picture,
      element("span", { className: "map-option-name", textContent: choice.label }),
      element("small", {
        textContent: choice.fits ? tileLine(choice) : `Takes ${choice.takes}`,
      }),
    ],
  );
  button.dataset.map = choice.name;
  button.setAttribute("aria-pressed", String(choice.current));
  button.onclick = () => pick(choice.name);
  return button;
}

export const tileLine = ({ most, mb }) => (most ? `Up to ${most} · ${mb} MB` : `${mb} MB`);

// With no address left the picture goes and the name stays.
function nextPicture(img, rest) {
  const next = rest.shift();
  if (next) img.src = next;
  else img.remove();
}
