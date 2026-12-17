// The device and replay information view (about-model.mjs), refreshed every second while open,
// with a Copy button for bug reports.

import { aboutSections, aboutText } from "../../ui/about-model.mjs";
import { element, tagEvent } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";

const REFRESH_MS = 1000;

function sectionElement({ title, rows }) {
  return element("section", {}, [
    element("h4", { textContent: title }),
    element(
      "dl",
      {},
      rows.flatMap(([k, v]) => [
        element("dt", { textContent: k }),
        element("dd", { textContent: v }),
      ]),
    ),
  ]);
}

async function copy(text, toast) {
  try {
    await navigator.clipboard.writeText(text);
    toast({ text: "Copied: device and replay information" });
  } catch {
    toast({ kind: "warning", text: "The browser did not allow copying; select the text instead." });
  }
}

export function mountAboutView(root, { snapshot, toast }) {
  const body = element("div", { className: "body" });
  const copyButton = tagEvent(
    element("button", { type: "button", className: "copy", textContent: "Copy" }),
    "button",
    { item: "copy_info" },
  );
  const close = tagEvent(
    element("button", { type: "button", className: "close", title: "Close" }, [icon("close", 14)]),
    "panel",
    { item: "info", open: false },
  );
  const view = element("div", { id: "about", className: "ui", hidden: true, role: "dialog" }, [
    element("div", { className: "head" }, [
      element("h3", { textContent: "Device and replay" }),
      copyButton,
      close,
    ]),
    body,
  ]);
  view.setAttribute("aria-label", "Device and replay information");
  root.append(view);
  const sections = () => aboutSections(snapshot());
  let shown = "";
  // Made again only on a change, so a selection of its text is kept meanwhile.
  const fill = () => {
    const now = sections();
    const text = aboutText(now);
    if (text === shown) return;
    shown = text;
    body.replaceChildren(...now.map(sectionElement));
  };
  let timer = null;
  const about = {
    element: view,
    get open() {
      return !view.hidden;
    },
    set(on) {
      view.hidden = !on;
      clearInterval(timer);
      if (!on) return;
      shown = "";
      fill();
      timer = setInterval(fill, REFRESH_MS);
    },
    text: () => aboutText(sections()),
  };
  copyButton.addEventListener("click", () => copy(about.text(), toast));
  close.addEventListener("click", () => about.set(false));
  return about;
}
