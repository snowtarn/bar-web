// The connection view ("stats for nerds"): the playback buffer's numbers, kept current while open.

import { element, tagTracked } from "../../../ui/dom.mjs";
import { track } from "../../../usage/track.mjs";
import { detailRows } from "./model.mjs";

const REFRESH_MS = 500;

export function mountConnectionView(root, connection) {
  const rows = element("dl");
  const close = tagTracked(
    element("button", { type: "button", className: "close", textContent: "✕", title: "Close" }),
    "panel",
  );
  const view = element("div", { id: "connection-view", className: "ui", hidden: true }, [
    element("div", { className: "head" }, [element("h3", { textContent: "Connection" }), close]),
    rows,
  ]);
  root.append(view);
  let timer = null;
  const draw = () =>
    rows.replaceChildren(
      ...detailRows(connection.value).flatMap(([label, value]) => [
        element("dt", { textContent: label }),
        element("dd", { textContent: value }),
      ]),
    );
  const show = (on) => {
    view.hidden = !on;
    clearInterval(timer);
    timer = on ? setInterval(draw, REFRESH_MS) : null;
    if (on) draw();
  };
  // Tracked only when the viewer chose it, not for the address's ?view=1.
  const choose = (on) => {
    show(on);
    track("panel", { item: "connection", open: on });
  };
  close.addEventListener("click", () => choose(false));
  return {
    element: view,
    get open() {
      return !view.hidden;
    },
    show,
    toggle: () => choose(view.hidden),
  };
}
