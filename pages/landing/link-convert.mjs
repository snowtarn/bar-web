// The landing page's offer to convert a pasted replay on demand (shared/conversions.mjs), in
// place of the request for a recording (docs/site.md, "Converting a replay on demand").

import { watchHref } from "../shared/page-addresses.mjs";
import { ASKING, askConversion } from "../ui/ask-conversion.mjs";
import { canTryAgain, failureText, refusalText } from "../ui/conversion-texts.mjs";
import { element, tagEvent, tagTracked } from "../ui/dom.mjs";

const LABEL = "Submit this replay";
const WHY = "This replay is not on this site yet. Submit it to watch it here.";

const note = (text) => element("p", { className: "note" }, [text]);

// A replay asked for already: its page tells how long it takes.
export function convertingParts(id, pages) {
  const link = element("a", { className: "button primary", href: watchHref(id, pages) }, [
    "See when it is ready",
  ]);
  return [note("This replay is being prepared."), tagEvent(link, "link", { item: "converting" })];
}

// A replay that was tried and cannot be converted.
export const failedParts = (reason) => [note(failureText(reason))];

// Asks for the replay and goes to its page while `current()`: the parts to show, or why it was
// refused and whether asking again can help.
async function submit({ id, pages, path, current = () => true }) {
  const answer = await askConversion(path, id);
  if (answer.state === "failed") return { parts: failedParts(answer.reason) };
  if (answer.error) return { refused: refusalText(answer), again: canTryAgain(answer) };
  if (current()) location.assign(watchHref(id, pages));
  return { parts: convertingParts(id, pages) }; // for a visitor who comes back here
}

async function press({ offer, button, says }, replay) {
  button.disabled = true;
  button.textContent = ASKING;
  says.textContent = "";
  const { parts, refused, again } = await submit(replay);
  if (parts) return offer.replaceWith(...parts);
  button.disabled = false;
  button.textContent = LABEL;
  says.textContent = refused;
  if (!again) offer.remove();
}

// The answer to a replay submitted already, by the button of the field it was pasted into
// (submit-box.mjs).
export async function submittedParts(replay) {
  const { parts, refused } = await submit(replay);
  return parts ?? [element("p", { className: "error" }, [refused])];
}

// `alone`: there is no other way to watch it here, so the offer says what it is for.
export function convertParts({ id, pages, path, alone }) {
  const className = alone ? "button primary" : "button";
  const button = tagTracked(element("button", { type: "button", className }, [LABEL]), "convert");
  const says = element("p", { className: "error" });
  const offer = element("div", { className: "offer" }, [...(alone ? [note(WHY)] : []), button]);
  button.addEventListener("click", () => press({ offer, button, says }, { id, pages, path }));
  return [offer, says];
}
