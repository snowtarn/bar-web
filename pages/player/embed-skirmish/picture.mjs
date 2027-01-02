// What the visitor sees first: a picture, a Play button and what it does. Nothing of the game is
// loaded before the press.

import { CREDIT_HREF } from "../../ui/credit-link.mjs";
import { element } from "../../ui/dom.mjs";
import { choiceText, downloadMb, paramsOf } from "./choice.mjs";

const PICTURE = new URL("./picture.jpg", import.meta.url).href;
const WHAT = "A skirmish against the AI";

/** The same game on the site's own page. */
export function tabAddress(open) {
  const url = new URL("/play", CREDIT_HREF);
  url.search = paramsOf(open).toString();
  return url.href;
}

const playButton = () => element("button", { type: "button", className: "button" }, ["Play"]);

const playLink = () =>
  element("a", { className: "button", target: "_blank", rel: "noopener" }, ["Play"]);

const noteOf = (open, newTab) =>
  newTab ? "Opens in a new tab" : `About ${downloadMb(open)} MB to download`;

/** `newTab`: the game cannot run here. `onPlay` hears the press where it can. */
export function mountPicture(root, { newTab, onPlay }) {
  const play = newTab ? playLink() : playButton();
  const what = element("p", { className: "what" });
  const note = element("p", { className: "note" });
  const card = element("section", { className: "first-picture" }, [
    element("img", { src: PICTURE, alt: "" }),
    element("h1", {}, ["Beyond All Reason"]),
    what,
    play,
    note,
  ]);
  const show = (open) => {
    what.textContent = choiceText(open) ?? WHAT;
    note.textContent = noteOf(open, newTab);
    if (newTab) play.href = tabAddress(open);
  };
  if (!newTab) play.addEventListener("click", onPlay);
  show({});
  root.append(card);
  return {
    show,
    loading: () => {
      play.disabled = true;
      note.textContent = "Loading";
    },
    failed: () => {
      play.disabled = false;
      note.textContent = "The game could not be loaded. Press Play to try again.";
    },
    remove: () => card.remove(),
  };
}
