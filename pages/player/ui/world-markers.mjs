// Markers in the picture, at a place of the map or on a unit, each for its time of the recording
// (world-markers-model.mjs): a label to press, and a circle on the ground. They are of the frame
// that is shown, so they are right after a jump too.

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { createScreenLayer } from "../features/screen-layer.mjs";
import { circleRound, onMinimap, shownAt, standsAt } from "./world-markers-model.mjs";

const COLOUR = "#ffffff";
const LINE = 2; // CSS px

function labelOf(marker, onPress) {
  const { id, label, icon: name } = marker;
  const text = label ? [element("span", { textContent: label })] : [];
  const button = element(
    "button",
    { type: "button", className: "world-marker", title: label ?? "", onclick: () => onPress(id) },
    [name ? icon(name, 14) : element("i"), ...text],
  );
  button.style.setProperty("--marker", marker.colour ?? COLOUR);
  button.hidden = true;
  return button;
}

function strokeCircle(context, points, colour) {
  context.beginPath();
  for (const [x, y] of points) context.lineTo(x, y);
  context.closePath();
  context.lineWidth = LINE;
  context.strokeStyle = colour;
  context.stroke();
}

export class WorldMarkers {
  #markers = [];
  #labels = new Map(); // marker -> its button
  #framesDrawn = null;

  constructor(viewer, canvas, onPress) {
    Object.assign(this, { viewer, onPress });
    this.layer = createScreenLayer(viewer, canvas, "world-circles");
    this.box = element("div", { id: "world-markers" });
    canvas.after(this.box);
  }

  /** In place of those before. */
  set(markers) {
    this.#markers = markers;
    this.#labels = new Map(markers.map((m) => [m, labelOf(m, (id) => this.onPress(id))]));
    this.box.replaceChildren(...this.#labels.values());
    this.layer.clear();
    this.#framesDrawn = null;
  }

  /** Once per frame of the page's, with the recording's frame that is shown. */
  tick(frame) {
    if (this.#markers.length === 0 || this.viewer.framesDrawn === this.#framesDrawn) return;
    this.#framesDrawn = this.viewer.framesDrawn;
    const standing = new Map(
      shownAt(this.#markers, frame).map((marker) => [marker, standsAt(this.viewer, marker)]),
    );
    for (const [marker, label] of this.#labels) this.#put(label, standing.get(marker));
    this.#circles([...standing].filter(([marker, at]) => marker.radius && at));
  }

  #put(label, at) {
    const point = at && this.layer.project(at);
    const shown = Boolean(point) && !onMinimap(this.viewer.minimapPlace, point);
    if (label.hidden === shown) label.hidden = !shown;
    if (shown) label.style.translate = `${point[0].toFixed(1)}px ${point[1].toFixed(1)}px`;
  }

  #circles(standing) {
    if (standing.length === 0) return this.layer.clear();
    this.layer.draw((context, _project, shape) => {
      for (const [{ radius, colour }, at] of standing)
        strokeCircle(context, shape(circleRound(this.viewer, at, radius)) ?? [], colour ?? COLOUR);
    });
  }
}
