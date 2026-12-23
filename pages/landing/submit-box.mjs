// "Submit a replay" beside the number of replays, on a site that converts replays on demand
// (docs/site.md, "Converting a replay on demand"): a small panel above the list with a field for
// a replay's link. The answer is the search bar's (landing.mjs answerLink), below the field.

import { ASKING } from "../ui/ask-conversion.mjs";
import { element, tagEvent } from "../ui/dom.mjs";
import { track } from "../usage/track.mjs";

const REPLAYS = "https://bar-rts.com/replays";
const LABEL = "Submit a replay";
const PANEL = "submit-panel";
const FIELD = "submit-link";

/**
 * One question at a time: `ask(text, current)` runs unless one is on its way. `forget` lets that
 * one go, and its `current()` is false from then on.
 */
export function oneAtATime(ask) {
  let asked = null;
  return {
    async ask(text) {
      if (asked) return;
      const mine = {};
      asked = mine;
      try {
        await ask(text, () => asked === mine);
      } finally {
        if (asked === mine) asked = null;
      }
    },
    forget() {
      asked = null;
    },
  };
}

const linkField = () =>
  element("input", {
    id: FIELD,
    type: "text",
    inputMode: "url",
    enterKeyHint: "send",
    autocapitalize: "off",
    autocomplete: "off",
    spellcheck: false,
    required: true,
  });

function linkForm(field) {
  const find = element("a", { href: REPLAYS, target: "_blank", rel: "noopener" }, [
    "Find a replay on bar-rts.com",
  ]);
  return element("form", {}, [
    element("label", { htmlFor: FIELD }, ["Paste a link from bar-rts.com"]),
    element("div", { className: "row" }, [
      field,
      element("button", { type: "submit", className: "button primary" }, ["Submit"]),
    ]),
    tagEvent(find, "link", { item: "bar-replays" }),
  ]);
}

const openButton = () =>
  element("button", { type: "button", id: "submit-toggle", "aria-controls": PANEL }, [LABEL]);

/** `answer(text, {out, current})` puts the answer to a link into `out` while `current()`. */
export function mountSubmitBox(countLine, answer) {
  const button = openButton();
  const field = linkField();
  const form = linkForm(field);
  const out = element("div", { className: "link-answer", role: "status" });
  const panel = element("section", { id: PANEL, "aria-label": LABEL }, [form, out]);

  const question = oneAtATime(async (text, current) => {
    out.replaceChildren(element("p", { className: "note" }, [ASKING]));
    await answer(text, { out, current });
  });
  const show = (open) => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  const set = (open) => {
    show(open);
    track("panel", { item: "submit", open });
    if (open) return field.focus();
    question.forget();
    out.replaceChildren();
    button.focus();
  };

  button.addEventListener("click", () => set(panel.hidden));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    question.ask(field.value);
  });
  for (const part of [button, panel])
    part.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) set(false);
    });
  show(false);
  countLine.querySelector("#count").after(button);
  countLine.after(panel);
}
