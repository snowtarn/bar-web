// The connection mark on the playback bar: the buffered ranges on the bar's line and, when the
// connection is not healthy, a few words and a lower speed to offer. The words open the view.

import { element, tagTracked } from "../../../ui/dom.mjs";
import { heldSegments, lowerSpeed, markText } from "./model.mjs";
import { mountConnectionView } from "./view.mjs";

function buildMark(root, track) {
  const held = element("div", { className: "held" });
  track.querySelector(".fill")?.before(held);
  const spinner = element("span", { className: "spinner", ariaHidden: "true" });
  const words = tagTracked(
    element("button", { type: "button", className: "words", title: "Connection details" }),
    "panel",
  );
  const offer = tagTracked(element("button", { type: "button", className: "offer" }), "speed");
  const mark = element("div", { id: "connection", className: "ui", hidden: true }, [
    spinner,
    words,
    offer,
  ]);
  root.append(mark);
  return { held, spinner, words, offer, mark };
}

function drawHeld(container, ranges, transport) {
  const parts = heldSegments(ranges, transport.first, transport.last);
  container.replaceChildren(
    ...parts.map((p) =>
      element("span", { style: `left: ${p.left.toFixed(3)}%; width: ${p.width.toFixed(3)}%` }),
    ),
  );
}

export function mountConnectionMark(root, bar, transport, connection) {
  const ui = buildMark(root, bar.ui.track);
  const view = mountConnectionView(root, connection);
  const state = { speed: null };
  ui.words.addEventListener("click", () => view.toggle());
  ui.offer.addEventListener("click", () => {
    if (state.speed !== null) transport.setPlayback(state.speed, transport.paused());
  });
  const draw = (status) => {
    drawHeld(ui.held, status?.ranges ?? [], transport);
    const text = markText(status);
    ui.mark.hidden = text === null;
    ui.words.textContent = text ?? "";
    ui.spinner.hidden = !status?.holding;
    state.speed = lowerSpeed(status);
    ui.offer.hidden = state.speed === null;
    ui.offer.textContent = state.speed === null ? "" : `play at ${state.speed}×`;
    bar.visibility.hold("connection", text !== null, performance.now());
  };
  connection.listen(draw);
  draw(connection.value);
  return { view, element: ui.mark };
}
