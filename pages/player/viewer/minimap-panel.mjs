// The minimap as a page component: the renderer draws it every frame into a rectangle of the
// canvas; this element lies over that rectangle, frames it and takes the pointer there. The
// browser's own menu never opens on it (a right click is the game's).
//   mountMinimap(root, viewer, canvas, { x, y, size, visible })
//   place({ x, y, size })  CSS pixels from the canvas's top left; size is the longer side
//   show(on)               shown or collapsed (nothing drawn, no pointer)
//   visible, rect, element, stop()
//   onPress = (e, [x, z]) => boolean  a press at map point (elmos) goes first here; true: taken

import { fromMinimap } from "./hud-model.mjs";

export const MINIMAP_SIZE = 280; // the longer side, CSS pixels
const MARGIN = 8;

function minimapRect(map, { x, y, size }) {
  const scale = size / Math.max(map.width, map.height);
  return { x, y, width: Math.round(map.width * scale), height: Math.round(map.height * scale) };
}

export function mountMinimap(
  root,
  viewer,
  canvas,
  { x = MARGIN, y = MARGIN, size = MINIMAP_SIZE, visible = true } = {},
) {
  const map = viewer.mapSize();
  const element = document.createElement("div");
  element.id = "minimap";
  element.className = "hud";
  root.append(element);
  const state = { x, y, size, visible };
  const apply = () => {
    const rect = minimapRect(map, state);
    const origin = canvas?.getBoundingClientRect() ?? { left: 0, top: 0 };
    Object.assign(element.style, {
      left: `${origin.left + rect.x}px`,
      top: `${origin.top + rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    element.hidden = !state.visible;
    viewer.setMinimapPlace(state.visible ? rect : null);
  };
  const pressed = { onPress: null };
  wirePointer(element, viewer, map, pressed);
  window.addEventListener("resize", apply);
  apply();
  return {
    element,
    get onPress() {
      return pressed.onPress;
    },
    set onPress(take) {
      pressed.onPress = take;
    },
    place(at) {
      Object.assign(state, at);
      apply();
    },
    show(on) {
      state.visible = on;
      apply();
    },
    get visible() {
      return state.visible;
    },
    get rect() {
      return minimapRect(map, state);
    },
    stop() {
      window.removeEventListener("resize", apply);
      viewer.setMinimapPlace(null);
      element.remove();
    },
  };
}

// A press goes to `pressed.onPress` first; else a left press moves the camera and a drag keeps moving it.
function wirePointer(element, viewer, map, pressed) {
  let dragging = false;
  const mapPoint = (e) => {
    const r = element.getBoundingClientRect();
    return fromMinimap(e.clientX - r.left, e.clientY - r.top, map, r.width, r.height);
  };
  const moveTo = (e) => {
    const [x, z] = mapPoint(e);
    viewer.camera.target[0] = x;
    viewer.camera.target[2] = z;
    viewer.camera.target[1] = viewer.groundHeight(x, z);
    viewer.cameraMoved();
  };
  element.addEventListener("contextmenu", (e) => e.preventDefault());
  element.addEventListener("pointerdown", (e) => {
    if (pressed.onPress?.(e, mapPoint(e))) return;
    if (e.button !== 0) return;
    dragging = true;
    element.setPointerCapture(e.pointerId);
    moveTo(e);
  });
  element.addEventListener("pointermove", (e) => dragging && moveTo(e));
  const end = () => {
    dragging = false;
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    element.addEventListener(type, end);
}
